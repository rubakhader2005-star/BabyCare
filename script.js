"use strict";

const dashboard = document.querySelector(".home__scroll");
const navigation = document.querySelector(".nav");
const form = document.querySelector("#log-form");
const fields = form.elements;
const measures = form.querySelector(".feeding-measures");
const feedback = document.querySelector("#log-status");
const typeGroup = form.querySelector(".log-types");
const optionList = form.querySelector(".log-options");
const optionTemplate = document.querySelector("#log-option");
const durationOutput = document.querySelector("#sleep-duration");
const measurements = [fields.duration, fields.quantity];

const logs = {
  feeding: {
    draftTitle: "مسودة تسجيل رضاعة",
    title: "تسجيل الرضاعة", icon: "bottle", subject: "الرضاعة",
    typeLabel: "نوع الرضاعة", timeLabel: "وقت الرضاعة",
    options: [
      { value: "breast", label: "رضاعة طبيعية", icon: "nursing" },
      { value: "formula", label: "حليب صناعي", icon: "bottle" },
      { value: "mixed", label: "كلاهما", icon: "mixed-feeding" }
    ]
  },
  sleep: {
    draftTitle: "مسودة تسجيل نوم",
    title: "تسجيل النوم", icon: "moon", subject: "النوم"
  },
  diaper: {
    draftTitle: "مسودة تغيير حفاض",
    title: "تسجيل تغيير الحفاض", icon: "diaper", subject: "تغيير الحفاض",
    typeLabel: "نوع الحفاض", timeLabel: "وقت التغيير",
    options: [
      { value: "wet", label: "مبلل", icon: "wet" },
      { value: "soiled", label: "متسخ", icon: "soiled" },
      { value: "both", label: "كلاهما", icon: "both-diaper" }
    ]
  }
};

const draftSection = document.querySelector("#draft-recovery");
const draftList = document.querySelector("#draft-list");
const draftTemplate = document.querySelector("#draft-item");
const draftDialog = document.querySelector("#draft-dialog");
const draftError = "تعذّر حفظ المسودة. يرجى المحاولة مرة أخرى.";
// If storage is blocked, Back still works and the edited form can be retried in this tab.
const unsavedEdits = new Map();
const homeStatus = document.querySelector("#home-status");
const storageWarning = document.querySelector("#storage-warning");
const storageKey = "babycare.v1";
const defaultSettings = Object.freeze({ night: false, contrast: false, size: "normal" });
const repeatLabels = { once: "مرة واحدة", daily: "يومياً", weekly: "أسبوعياً" };
const syncStates = {
  demo: { icon: "synced", label: "تمت المزامنة (تجريبي)" },
  local: { icon: "local-record", label: "محفوظ محلياً" },
  pending: { icon: "pending-sync", label: "بانتظار المزامنة" },
  synced: { icon: "synced", label: "تمت المزامنة (تجريبي)" }
};
let activeLog;
let opener;
let activityDay;

function localDay(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, "0"))
    .join("-");
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}

function makeRecord(activity, { start, date = localDay(), time, notes = "", ...details }, caregiverId, syncStatus = "pending") {
  return {
    id: newId(), activity, occurredAt: start || date + "T" + time,
    caregiverId, notes: notes.trim(), createdAt: new Date().toISOString(), syncStatus, ...details
  };
}

function initialState(demo) {
  const day = localDay();
  return {
    baby: { name: "ليان", age: "8 أشهر" },
    drafts: {},
    currentCaregiverId: "mother",
    caregivers: [
      { id: "mother", name: "نور", relationship: "الأم", access: "manage" },
      { id: "father", name: "أحمد", relationship: "الأب", access: "log" },
      { id: "grandmother", name: "أم أحمد", relationship: "الجدة", access: "log" }
    ],
    records: demo ? [
      makeRecord("diaper", { time: "11:00", type: "wet" }, "father", "demo"),
      makeRecord("feeding", { time: "10:30", type: "breast", duration: 15 }, "mother", "demo"),
      makeRecord("sleep", { start: day + "T09:00", end: day + "T10:30", durationMinutes: 90 }, "grandmother", "demo")
    ] : [],
    reminders: demo ? [
      { id: newId(), titleText: "موعد الرضاعة", activity: "feeding", time: "12:30", repeat: "daily", anchor: day, enabled: true },
      { id: newId(), titleText: "موعد النوم", activity: "sleep", time: "14:00", repeat: "daily", anchor: day, enabled: true },
      { id: newId(), titleText: "تغيير الحفاض", activity: "diaper", time: "16:00", repeat: "daily", anchor: day, enabled: false }
    ] : [],
    settings: { ...defaultSettings },
    continuity: {
      simulateOffline: false,
      lastSyncAt: demo && navigator.onLine ? new Date().toISOString() : null
    }
  };
}

const hasText = value => typeof value === "string" && value.trim().length > 0;
const validTime = value => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;

function validDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value);
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value);
}

function validStamp(value) {
  return typeof value === "string" && value[10] === "T" &&
    validDay(value.slice(0, 10)) && validTime(value.slice(11));
}

function validRecord(record) {
  if (!validStamp(record.occurredAt) || !hasText(record.caregiverId) ||
      !hasText(record.createdAt) || !Number.isFinite(Date.parse(record.createdAt)) ||
      !hasText(record.syncStatus) || !Object.hasOwn(syncStates, record.syncStatus) ||
      (record.notes != null && typeof record.notes !== "string")) return false;
  if (record.activity === "sleep") {
    return validStamp(record.end) && record.end > record.occurredAt &&
      record.durationMinutes === (Date.parse(record.end + "Z") - Date.parse(record.occurredAt + "Z")) / 60000;
  }
  if (record.activity === "diaper") return logs.diaper.options.some(item => item.value === record.type);
  if (record.activity !== "feeding") return false;
  if (record.type === "breast") return positive(record.duration) && record.quantity == null;
  if (record.type === "formula") return positive(record.quantity) && record.duration == null;
  return record.type === "mixed" && positive(record.duration) && positive(record.quantity);
}

function validReminder(item) {
  return hasText(item.titleText) && ["feeding", "sleep", "diaper", "other"].includes(item.activity) &&
    validTime(item.time) && validDay(item.anchor) && hasText(item.repeat) && Object.hasOwn(repeatLabels, item.repeat) &&
    typeof item.enabled === "boolean";
}

// Keep raw strings (including incomplete measurements) until the user submits a record.
function validDraft(activity, draft) {
  if (!hasText(draft?.updatedAt) || !Number.isFinite(Date.parse(draft.updatedAt))) return false;
  const values = draft.values;
  if (!values || typeof values.notes !== "string") return false;
  const names = ["notes"];
  if (activity === "sleep") {
    names.push("start", "end");
  } else {
    if (!validDay(draft.date)) return false;
    names.push("time");
    if (values.type !== undefined) {
      if (!logs[activity].options.some(option => option.value === values.type)) return false;
      names.push("type");
      if (activity === "feeding") {
        if (values.type !== "formula") names.push("duration");
        if (values.type !== "breast") names.push("quantity");
      }
    }
  }
  return Object.keys(values).length === names.length && names.every(name => typeof values[name] === "string");
}

// A damaged entry must not discard its valid siblings or re-seed deleted items.
let savedSnapshot;
let needsBackup = false;
function restoreState(data) {
  const restored = initialState(false);
  function readList(items, validate) {
    const ids = new Set();
    if (!Array.isArray(items)) {
      needsBackup = true;
      return [];
    }
    return items.filter(item => {
      if (!hasText(item?.id) || ids.has(item.id) || !validate(item)) {
        needsBackup = true;
        return false;
      }
      ids.add(item.id);
      return true;
    });
  }
  restored.records = readList(data?.records, validRecord);
  for (const activity of Object.keys(logs)) {
    const draft = data?.drafts?.[activity];
    if (draft === undefined) continue;
    if (validDraft(activity, draft)) restored.drafts[activity] = draft;
    else needsBackup = true;
  }
  // Existing local-only records join the queue without changing their IDs or activity data.
  for (const record of restored.records) {
    if (record.syncStatus === "local") record.syncStatus = "pending";
  }
  restored.reminders = readList(data?.reminders, validReminder);
  const people = readList(data?.caregivers, person => hasText(person.name) &&
    hasText(person.relationship) && ["manage", "view", "log"].includes(person.access));
  if (people.some(person => person.id === data.currentCaregiverId)) {
    restored.currentCaregiverId = data.currentCaregiverId;
  } else if (!people.some(person => person.id === restored.currentCaregiverId)) {
    people.unshift(restored.caregivers[0]);
    needsBackup = true;
  }
  restored.caregivers = people;
  if (hasText(data?.baby?.name) && hasText(data.baby.age)) restored.baby = data.baby;
  const settings = data?.settings;
  for (const key of ["night", "contrast"]) {
    if (typeof settings?.[key] === "boolean") restored.settings[key] = settings[key];
  }
  if (["normal", "large", "largest"].includes(settings?.size)) restored.settings.size = settings.size;
  restored.continuity.simulateOffline = data?.continuity?.simulateOffline === true;
  const last = data?.continuity?.lastSyncAt;
  if (hasText(last) && Number.isFinite(Date.parse(last))) restored.continuity.lastSyncAt = last;
  return restored;
}

function loadState() {
  try {
    savedSnapshot = localStorage.getItem(storageKey);
  } catch {
    storageWarning.textContent = "تعذّر الوصول إلى التخزين المحلي. لن يتم حفظ التغييرات.";
    return initialState(false);
  }
  if (savedSnapshot === null) return initialState(true);
  let data;
  try {
    data = JSON.parse(savedSnapshot);
  } catch {
    needsBackup = true;
  }
  const restored = restoreState(data);
  if (needsBackup) storageWarning.textContent = "تعذّرت قراءة بعض البيانات المحلية. نعرض البيانات المتاحة فقط.";
  return restored;
}

let state = loadState();
const saveError = document.createElement("p");
saveError.className = "field-error";
saveError.setAttribute("role", "alert");

// Commit to memory only after the complete snapshot has been written.
function saveChanges(changes, target, background = false) {
  const next = { ...state, ...changes };
  let message = "تعذّر الحفظ على هذا الجهاز. تحقّقي من مساحة التخزين وإعدادات المتصفح ثم حاولي مجدداً.";
  try {
    if (savedSnapshot === undefined) {
      message = "تعذّر الحفظ. اسمحي للمتصفح بالتخزين المحلي ثم أعيدي تحميل الصفحة.";
      throw new Error("Storage unavailable");
    }
    if (localStorage.getItem(storageKey) !== savedSnapshot) {
      message = "تعذّر الحفظ لأن البيانات تغيّرت في صفحة أخرى. أعيدي تحميل الصفحة لعرض أحدث البيانات.";
      throw new Error("Storage changed");
    }
    const json = JSON.stringify(next);
    if (needsBackup) localStorage.setItem(storageKey + ".recovery." + newId(), savedSnapshot);
    needsBackup = false;
    localStorage.setItem(storageKey, json);
    savedSnapshot = json;
    state = next;
    if (!background) saveError.remove();
    storageWarning.textContent = "";
    return true;
  } catch {
    if (background) return false;
    if (target) {
      target.before(saveError);
      saveError.textContent = message;
      saveError.scrollIntoView({ block: "nearest" });
    } else {
      storageWarning.textContent = message;
    }
    return false;
  }
}
if (savedSnapshot === null && !saveChanges({})) state.continuity.lastSyncAt = null;

for (const identity of document.querySelectorAll(".profile__identity")) {
  identity.querySelector("h2").textContent = state.baby.name;
  identity.querySelector("span").textContent = state.baby.age;
}
for (const name of document.querySelectorAll("[data-baby]")) name.textContent = state.baby.name;

function localTime() {
  const now = new Date();
  return [now.getHours(), now.getMinutes()]
    .map(part => String(part).padStart(2, "0"))
    .join(":");
}

function showError(name, invalid) {
  document.getElementById(name + "-error").hidden = !invalid;
  const controls = form.querySelectorAll('[aria-describedby="' + name + '-error"]');
  for (const control of controls) {
    control.setAttribute("aria-invalid", String(invalid));
  }
}

function configureFields(log) {
  const isSleep = activeLog === "sleep";
  form.querySelector(".sleep-fields").hidden = !isSleep;
  fields.start.disabled = fields.end.disabled = !isSleep;
  typeGroup.hidden = fields.time.disabled = fields.time.closest(".field").hidden = isSleep;
  optionList.replaceChildren();
  if (isSleep) return;

  document.querySelector("#type-label").textContent = log.typeLabel;
  document.querySelector("#type-error").textContent = "يرجى اختيار " + log.typeLabel + ".";
  document.querySelector("#time-label").textContent = log.timeLabel;
  document.querySelector("#time-error").textContent = "يرجى إدخال " + log.timeLabel + ".";
  for (const option of log.options) {
    const card = optionTemplate.content.cloneNode(true);
    card.querySelector("input").value = option.value;
    card.querySelector(".option-label").textContent = option.label;
    card.querySelector(".care-icon use").setAttribute("href", "#" + option.icon);
    optionList.append(card);
  }
}

function updateMeasurements() {
  const type = activeLog === "feeding" ? fields.namedItem("type").value : "";
  measures.hidden = !type;
  for (const input of measurements) {
    const singleType = input === fields.duration ? "breast" : "formula";
    const visible = type === "mixed" || type === singleType;
    input.disabled = !visible;
    input.closest(".field").hidden = !visible;
    if (!visible) showError(input.name, false);
  }
}

function durationText(minutes, compact = false) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [];
  if (hours === 1) parts.push(compact ? "ساعة" : "ساعة واحدة");
  else if (hours === 2) parts.push("ساعتان");
  else if (hours) parts.push(hours + (hours % 100 >= 3 && hours % 100 <= 10 ? " ساعات" : " ساعة"));
  if (rest === 1) parts.push("دقيقة واحدة");
  else if (rest === 2) parts.push("دقيقتان");
  else if (rest) parts.push(rest + (rest <= 10 ? " دقائق" : " دقيقة"));
  return parts.join(" و");
}

function updateSleep(submitting = false) {
  const { start, end } = fields;
  // Subtract full local date-time values, including the date across midnight.
  const minutes = (end.valueAsNumber - start.valueAsNumber) / 60000;
  const complete = Boolean(start.value && end.value);
  const invalid = start.validity.badInput || end.validity.badInput ||
    (start.value && !validStamp(start.value)) || (end.value && !validStamp(end.value)) ||
    (complete ? minutes <= 0 || !Number.isInteger(minutes) : submitting);
  durationOutput.value = complete && !invalid ? durationText(minutes) : "—";
  showError("sleep", invalid);
  return { invalid, minutes };
}

function prepareForm(draft) {
  form.reset();
  activityDay = draft?.date || localDay();
  if (!fields.time.disabled) fields.time.value = localTime();
  if (!fields.time.disabled && activityDay !== localDay()) {
    document.querySelector("#time-label").textContent += " · " + dateFormat.format(new Date(activityDay));
  }
  for (const [name, value] of Object.entries(draft?.values || {})) {
    fields.namedItem(name).value = value;
  }
  for (const name of ["type", "time", "duration", "quantity"]) {
    showError(name, false);
  }
  updateMeasurements();
  if (activeLog === "sleep") updateSleep();
}

function openLog(button) {
  homeStatus.textContent = "";
  saveError.remove();
  opener = button;
  activeLog = button.dataset.screen;
  const log = logs[activeLog];
  const title = document.querySelector("#log-title");
  form.className = activeLog;
  title.textContent = log.title;
  form.querySelector(".log-header use").setAttribute("href", "#" + log.icon);
  document.querySelector("#save-label").textContent = "حفظ " + log.subject;
  fields.notes.placeholder = "أضيفي أي ملاحظات عن " + log.subject + "...";
  configureFields(log);
  const draft = unsavedEdits.get(activeLog) || state.drafts[activeLog];
  prepareForm(draft);
  lastFormValues = unsavedEdits.has(activeLog) ? null : JSON.stringify(readLog());
  feedback.textContent = "";
  feedback.classList.remove("field-error");
  dashboard.hidden = navigation.hidden = true;
  form.hidden = false;
  document.title = log.title + " | BabyCare";
  form.querySelector(".log-scroll").scrollTop = 0;
  title.focus({ preventScroll: true });
  if (unsavedEdits.has(activeLog)) {
    feedback.classList.add("field-error");
    feedback.textContent = draftError;
  } else if (draft) {
    feedback.textContent = "استعدنا تسجيلكِ السابق، يمكنكِ المتابعة من حيث توقفتِ.";
  }
}

for (const button of dashboard.querySelectorAll(".quick-log [data-screen]")) {
  button.addEventListener("click", () => openLog(button));
}

function showHomeMessage(message) {
  dashboard.scrollTop = 0;
  homeStatus.textContent = message;
  homeStatus.focus({ preventScroll: true });
}

function closeLog(message = "") {
  const activity = activeLog;
  activeLog = null;
  form.hidden = true;
  dashboard.hidden = navigation.hidden = false;
  document.title = "الرئيسية | BabyCare";
  renderDrafts();
  if (message) {
    renderSummary();
    updateUpcoming();
    showHomeMessage(message);
  } else {
    const backTarget = opener.isConnected ? opener : draftList.querySelector('[data-screen="' + activity + '"]');
    backTarget?.focus({ preventScroll: true });
  }
}

// FormData omits disabled fields, so switching feeding types also removes stale measurements.
function readLog() {
  return Object.fromEntries(new FormData(form));
}

let lastFormValues;
function saveDraft(manual = false) {
  const values = readLog();
  const snapshot = JSON.stringify(values);
  if (!manual && snapshot === lastFormValues) return true;
  const draft = { values, updatedAt: new Date().toISOString() };
  if (activeLog !== "sleep") draft.date = activityDay;
  const drafts = { ...state.drafts, [activeLog]: draft };
  const saved = saveChanges({ drafts }, null, true);
  saveError.remove();
  feedback.classList.toggle("field-error", !saved);
  if (!saved) {
    unsavedEdits.set(activeLog, draft);
    lastFormValues = null;
    if (feedback.textContent !== draftError) feedback.textContent = draftError;
    return false;
  }
  unsavedEdits.delete(activeLog);
  lastFormValues = snapshot;
  // Keep the live region unchanged on subsequent keystrokes.
  if (!manual && !feedback.querySelector("svg")) {
    const icon = form.querySelector('[value="draft"] svg').cloneNode(true);
    feedback.replaceChildren(icon, "تم حفظ المسودة تلقائياً.");
  }
  return true;
}

document.querySelector("#log-back").addEventListener("click", () => {
  if (activeLog) closeLog(saveDraft() ? "" : draftError);
});

function handleLogChange(event) {
  if (!activeLog) return;
  const name = event.target.name;
  if (name === "start" || name === "end") updateSleep();
  else if (name !== "notes") showError(name, false);
  if (name === "type") updateMeasurements();
  saveDraft();
}
form.addEventListener("input", handleLogChange);
form.addEventListener("change", handleLogChange);

// Accept both Arabic digit sets as well as Western digits on mobile keyboards.
function normalizeDigits(value) {
  return value.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
}

function validateTimedLog(data) {
  const errors = [];
  if (!logs[activeLog].options.some(item => item.value === data.type)) {
    errors.push(optionList.querySelector("input"));
  }
  if (!validTime(data.time) || fields.time.validity.badInput) errors.push(fields.time);

  for (const input of measurements) {
    if (input.disabled) continue;
    const value = normalizeDigits(input.value);
    const amount = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(amount) || amount <= 0) {
      errors.push(input);
    } else {
      data[input.name] = amount;
    }
  }

  for (const name of ["type", "time", "duration", "quantity"]) {
    showError(name, errors.some(input => input.name === name));
  }
  return errors[0];
}

form.addEventListener("submit", event => {
  event.preventDefault();
  if (!activeLog || form.hidden) return;
  if (event.submitter?.value === "draft") {
    if (saveDraft(true)) closeLog("تم حفظ المسودة، يمكنكِ إكمالها لاحقاً.");
    return;
  }
  const data = readLog();

  let invalidField;
  if (activeLog === "sleep") {
    const { invalid, minutes } = updateSleep(true);
    if (invalid) invalidField = fields.start.value ? fields.end : fields.start;
    else data.durationMinutes = minutes;
  } else {
    data.date = activityDay;
    invalidField = validateTimedLog(data);
  }
  if (invalidField) {
    invalidField.focus({ preventScroll: true });
    invalidField.closest(".field, fieldset").scrollIntoView({ block: "center" });
    return;
  }

  // A single storage write replaces the draft with its completed record, or leaves both untouched.
  const record = makeRecord(activeLog, data, state.currentCaregiverId);
  const changes = { records: [record, ...state.records], drafts: withoutDraft(activeLog) };
  if (!saveChanges(changes, feedback)) return;
  unsavedEdits.delete(activeLog);
  closeLog(isOnline() ? "تم تسجيل " + logs[activeLog].subject + " بنجاح." : offlineConfirmation);
  updateConnection();
});

function withoutDraft(activity) {
  const drafts = { ...state.drafts };
  delete drafts[activity];
  return drafts;
}

function renderDrafts() {
  const entries = Object.entries(state.drafts)
    .sort(([, a], [, b]) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  draftSection.hidden = entries.length === 0;
  draftList.replaceChildren();
  for (const [activity, draft] of entries) {
    const item = draftTemplate.content.firstElementChild.cloneNode(true);
    const { icon, draftTitle } = logs[activity];
    item.classList.add(activity);
    item.querySelector(".care-icon use").setAttribute("href", "#" + icon);
    item.querySelector("h3").textContent = draftTitle;
    const time = item.querySelector("time");
    time.dateTime = draft.updatedAt;
    time.textContent = "آخر حفظ: " + localTimestamp.format(new Date(draft.updatedAt));
    const resume = item.querySelector(".resume-draft");
    resume.dataset.screen = activity;
    resume.setAttribute("aria-label", "متابعة التسجيل، " + draftTitle);
    resume.addEventListener("click", () => openLog(resume));
    const remove = item.querySelector(".delete-draft");
    remove.setAttribute("aria-label", "حذف المسودة، " + draftTitle);
    remove.addEventListener("click", () => {
      draftDialog.dataset.activity = activity;
      document.querySelector("#draft-title").textContent = draftTitle;
      draftDialog.showModal();
    });
    draftList.append(item);
  }
}

draftDialog.querySelector("form").addEventListener("submit", event => {
  if (event.submitter?.value !== "delete") return;
  event.preventDefault();
  if (!draftDialog.open) return;
  const drafts = withoutDraft(draftDialog.dataset.activity);
  if (!saveChanges({ drafts }, draftDialog.querySelector(".log-actions"))) return;
  unsavedEdits.delete(draftDialog.dataset.activity);
  draftDialog.close();
  renderDrafts();
  showHomeMessage("تم حذف المسودة.");
});

// S05 — Care history
const historyScreen = document.querySelector("#care-history");
const historyDate = document.querySelector("#history-date");
const filters = historyScreen.querySelectorAll("[data-filter]");
const recordTemplate = document.querySelector("#history-card");
const recordList = document.querySelector("#history-records");
const historyFeedback = document.querySelector("#history-feedback");
const sharingScreen = document.querySelector("#shared-care");
const remindersScreen = document.querySelector("#reminders");
const settingsScreen = document.querySelector("#settings");
const screens = {
  home: dashboard, history: historyScreen, sharing: sharingScreen,
  reminders: remindersScreen, settings: settingsScreen
};

// All three status cards are rendered together whenever connectivity changes.
const connection = dashboard.querySelector(".connection");
for (const screen of [historyScreen, sharingScreen, remindersScreen, settingsScreen]) {
  const profile = form.querySelector(".profile--compact").cloneNode(true);
  const headingId = screen.id + "-baby";
  profile.querySelector("h2").id = headingId;
  profile.setAttribute("aria-labelledby", headingId);
  const main = screen.querySelector("main");
  if (screen === historyScreen || screen === sharingScreen) main.prepend(connection.cloneNode(true));
  main.prepend(profile);
}

// Date-only values stay on their calendar day regardless of the device time zone.
const dateFormat = new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
});
const dayFormat = new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
  weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
});

function displayTime(stamp) {
  const hour = Number(stamp.slice(11, 13));
  return (hour % 12 || 12) + stamp.slice(13, 16) + (hour < 12 ? " صباحاً" : " مساءً");
}

function recordSummary(record) {
  if (record.activity === "sleep") {
    return ["نوم", "المدة: " + durationText(record.durationMinutes, true)];
  }
  const type = logs[record.activity].options.find(option => option.value === record.type);
  if (record.activity === "diaper") return ["تغيير حفاض", type.label];
  const details = [];
  if (record.duration) details.push("المدة: " + durationText(record.duration, true));
  if (record.quantity) details.push("الكمية: " + record.quantity + " مل");
  return [record.type === "mixed" ? "رضاعة مختلطة" : type.label, details.join(" · ")];
}

function newestFirst(a, b) {
  return b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt);
}

function renderSummary() {
  const today = localDay();
  for (const output of dashboard.querySelectorAll("[data-latest]")) {
    let latest;
    for (const record of state.records) {
      if (record.activity === output.dataset.latest && (!latest || newestFirst(record, latest) < 0)) {
        latest = record;
      }
    }
    if (!latest) {
      output.textContent = "لا توجد سجلات بعد.";
      continue;
    }
    const time = document.createElement("time");
    time.dateTime = latest.occurredAt;
    const day = latest.occurredAt.slice(0, 10);
    time.textContent = displayTime(latest.occurredAt);
    if (day !== today) time.textContent += "، " + dateFormat.format(new Date(day));
    output.replaceChildren(time);
  }
}
renderSummary();

function renderRecord(record, shared = false) {
  const card = recordTemplate.content.firstElementChild.cloneNode(true);
  const [title, details] = recordSummary(record);
  card.classList.add(record.activity);
  card.querySelector(".care-icon use").setAttribute("href", "#" + logs[record.activity].icon);
  card.querySelector("h2").textContent = title;
  card.querySelector(".record-detail").textContent = details;
  const when = card.querySelector(".record-when");
  const day = record.occurredAt.slice(0, 10);
  when.dateTime = record.occurredAt;
  when.querySelector("span").textContent = dateFormat.format(new Date(day));
  if (record.activity === "sleep") {
    const range = card.querySelector(".record-sleep");
    range.hidden = false;
    const [start, end] = range.querySelectorAll("time");
    start.dateTime = record.occurredAt;
    start.textContent = displayTime(record.occurredAt);
    end.dateTime = record.end;
    end.textContent = displayTime(record.end);
    if (!record.end.startsWith(day)) {
      end.textContent += "، " + dateFormat.format(new Date(record.end.slice(0, 10)));
    }
  } else {
    when.querySelector("strong").textContent = displayTime(record.occurredAt);
  }
  if (!shared && record.notes?.trim()) {
    const notes = card.querySelector(".record-notes");
    notes.hidden = false;
    notes.textContent = record.notes.trim();
  }
  const person = state.caregivers.find(item => item.id === record.caregiverId);
  const by = person ? person.name + " (" + person.relationship + ")" : "مقدم رعاية غير معروف";
  card.querySelector(".record-caregiver").textContent = "بواسطة: " + by;
  renderSyncBadge(card.querySelector(".record-sync"), record.syncStatus);
  return card;
}

function renderSyncBadge(badge, status) {
  badge.dataset.sync = status;
  badge.querySelector("use").setAttribute("href", "#" + syncStates[status].icon);
  badge.querySelector("span").textContent = syncStates[status].label;
}

function renderHistory() {
  const day = historyDate.value;
  const selected = historyScreen.querySelector('[aria-pressed="true"]').dataset.filter;
  const dateLabel = dayFormat.format(historyDate.valueAsDate);
  document.querySelector("#date-text").textContent = dateLabel;
  const matches = state.records
    .filter(record => record.occurredAt.startsWith(day + "T") &&
      (selected === "all" || record.activity === selected))
    .sort(newestFirst);
  recordList.replaceChildren(...matches.map(record => renderRecord(record)));
  historyFeedback.classList.toggle("visually-hidden", matches.length > 0);
  historyFeedback.textContent = matches.length
    ? dateLabel + "، عدد السجلات: " + matches.length
    : "لا توجد سجلات رعاية لهذا اليوم.";
}

function selectFilter(selected) {
  for (const button of filters) {
    button.setAttribute("aria-pressed", String(button === selected));
  }
  renderHistory();
}

for (const button of filters) {
  button.addEventListener("click", () => selectFilter(button));
}

historyDate.addEventListener("change", () => {
  if (!historyDate.value) historyDate.value = localDay();
  renderHistory();
});
historyDate.addEventListener("click", () => historyDate.showPicker?.());
for (const button of historyScreen.querySelectorAll("[data-days]")) {
  button.addEventListener("click", () => {
    historyDate.stepUp(Number(button.dataset.days));
    renderHistory();
  });
}

// S06 — Shared care. No invitations or access changes leave this page.
const caregiverList = document.querySelector("#caregivers");
const caregiverTemplate = document.querySelector("#caregiver-card");
const caregiverDialog = document.querySelector("#caregiver-dialog");
const caregiverForm = document.querySelector("#caregiver-form");
const caregiverFeedback = document.querySelector("#caregiver-feedback");
const addCaregiver = document.querySelector("#add-caregiver");
const permissions = {
  manage: { label: "إدارة الرعاية", icon: "shield" },
  view: { label: "عرض السجلات فقط", icon: "view-access" },
  log: { label: "عرض وتسجيل الأنشطة", icon: "log-access" }
};

function renderCaregiver(person) {
  const card = caregiverTemplate.content.firstElementChild.cloneNode(true);
  const permission = permissions[person.access];
  card.querySelector("bdi").textContent = person.name;
  card.querySelector(".caregiver-name span").hidden = person.id !== state.currentCaregiverId;
  card.querySelector(".caregiver-role").textContent = person.relationship;
  card.querySelector(".caregiver-access span").textContent = permission.label;
  card.querySelector(".caregiver-access use").setAttribute("href", "#" + permission.icon);
  return card;
}

caregiverList.replaceChildren(...state.caregivers.map(renderCaregiver));

function showDialogError(field, invalid) {
  const errorId = field.getAttribute("aria-describedby");
  document.getElementById(errorId).hidden = !invalid;
  for (const input of field.form.querySelectorAll('[name="' + field.name + '"]')) {
    input.setAttribute("aria-invalid", String(invalid));
  }
}

addCaregiver.addEventListener("click", () => {
  caregiverForm.reset();
  caregiverFeedback.textContent = "";
  for (const field of caregiverForm.querySelectorAll("input")) {
    showDialogError(field, false);
  }
  caregiverDialog.showModal();
  caregiverDialog.scrollTop = 0;
});

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("close", () => {
    if (dialog.contains(saveError)) saveError.remove();
  });
  for (const button of dialog.querySelectorAll('button[type="button"]')) {
    button.addEventListener("click", () => dialog.close());
  }
  dialog.addEventListener("input", event => showDialogError(event.target, false));
}

caregiverDialog.addEventListener("close", () => addCaregiver.focus({ preventScroll: true }));
caregiverForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!caregiverDialog.open) return;
  const values = new FormData(caregiverForm);
  const person = {
    id: newId(),
    name: values.get("caregiverName").trim(),
    relationship: values.get("relationship").trim(),
    access: values.get("access")
  };
  const checks = [
    [caregiverForm.elements.caregiverName, person.name],
    [caregiverForm.elements.relationship, person.relationship],
    [caregiverForm.elements.access[0], person.access]
  ];
  for (const [field, value] of checks) showDialogError(field, !value);
  const invalid = checks.find(([, value]) => !value);
  if (invalid) {
    invalid[0].focus();
    return;
  }
  if (!saveChanges({ caregivers: [...state.caregivers, person] }, caregiverForm.querySelector(".log-actions"))) return;
  caregiverList.append(renderCaregiver(person));
  caregiverDialog.close();
  caregiverFeedback.textContent = "تمت إضافة مقدم الرعاية إلى القائمة التجريبية.";
  caregiverFeedback.scrollIntoView({ block: "center" });
});

// S07 — Local schedules only. Nothing here requests or sends notifications.
const upcoming = document.querySelector("#upcoming-reminder");
const reminderList = document.querySelector("#reminder-list");
const reminderTemplate = document.querySelector("#reminder-card");
const reminderFeedback = document.querySelector("#reminder-feedback");
const addReminder = document.querySelector("#add-reminder");
const reminderDialog = document.querySelector("#reminder-dialog");
const reminderForm = document.querySelector("#reminder-form");
const reminderFields = reminderForm.querySelectorAll("input, select");
const deleteDialog = document.querySelector("#delete-dialog");
const weekday = new Intl.DateTimeFormat("ar", { weekday: "long" });
let editingReminder;
let deletingReminder;
let remindersOpener;

function nextOccurrence(reminder, now) {
  if (!reminder.enabled) return null;
  const once = reminder.repeat === "once";
  const day = once ? reminder.anchor : localDay(now);
  const next = new Date(day + "T" + reminder.time);
  if (once) return next > now ? next : null;
  const weekly = reminder.repeat === "weekly";
  if (weekly) {
    const target = new Date(reminder.anchor + "T12:00").getDay();
    next.setDate(next.getDate() + (target - next.getDay() + 7) % 7);
  }
  // Calendar days preserve local wall time across changes in UTC offset.
  if (next <= now) next.setDate(next.getDate() + (weekly ? 7 : 1));
  return next;
}

function reminderTime(time) {
  const hour = Number(time.slice(0, 2));
  const period = hour < 12 ? "صباحاً" : hour === 12 ? "ظهراً" : "مساءً";
  return (hour % 12 || 12) + time.slice(2) + " " + period;
}

function updateUpcoming() {
  const now = new Date();
  let closest;
  for (const reminder of state.reminders) {
    const date = nextOccurrence(reminder, now);
    if (date && (!closest || date < closest.date)) closest = { reminder, date };
  }
  if (!closest) {
    upcoming.textContent = "لا توجد تذكيرات قادمة.";
    return;
  }
  const { reminder, date } = closest;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const day = localDay(date);
  let prefix = "";
  if (day !== localDay(now)) {
    prefix = day === localDay(tomorrow) ? "غداً " : dateFormat.format(new Date(day)) + "، ";
  }
  const time = document.createElement("time");
  time.dateTime = day + "T" + reminder.time;
  time.textContent = prefix + "الساعة " + reminderTime(reminder.time);
  upcoming.replaceChildren(reminder.titleText + " ", time);
}

// Refresh the displayed time only while the prototype is visible.
let clockRefresh;
let summaryDay = localDay();
function refreshClock() {
  clearTimeout(clockRefresh);
  if (document.hidden) return;
  if (summaryDay !== localDay()) {
    summaryDay = localDay();
    renderSummary();
  }
  updateUpcoming();
  clockRefresh = setTimeout(refreshClock, 60000 - Date.now() % 60000);
}
document.addEventListener("visibilitychange", refreshClock);
refreshClock();

function updateSwitch(button, enabled) {
  button.setAttribute("aria-checked", String(enabled));
  button.querySelector(".switch-status").textContent = enabled ? "مفعّل" : "متوقف";
}

function renderReminder(reminder) {
  const card = reminderTemplate.content.firstElementChild.cloneNode(true);
  card.classList.add(reminder.activity);
  const icon = logs[reminder.activity]?.icon || "bell";
  card.querySelector("use").setAttribute("href", "#" + icon);
  card.querySelector("h3").textContent = reminder.titleText;
  const time = card.querySelector("time");
  time.dateTime = reminder.time;
  time.textContent = reminderTime(reminder.time);
  card.querySelector(".reminder-details p span").textContent = repeatLabels[reminder.repeat];
  const toggle = card.querySelector(".switch-control");
  toggle.setAttribute("aria-label", "تفعيل تذكير " + reminder.titleText);
  updateSwitch(toggle, reminder.enabled);
  toggle.addEventListener("click", () => {
    reminderFeedback.textContent = "";
    const updated = { ...reminder, enabled: !reminder.enabled };
    const reminders = state.reminders.map(item => item.id === reminder.id ? updated : item);
    if (!saveChanges({ reminders }, card.querySelector(".reminder-tools"))) return;
    reminder = updated;
    updateSwitch(toggle, reminder.enabled);
    updateUpcoming();
  });
  const edit = card.querySelector(".edit-reminder");
  edit.setAttribute("aria-label", "تعديل " + reminder.titleText);
  edit.addEventListener("click", () => openReminderDialog(reminder));
  const remove = card.querySelector(".delete-reminder");
  remove.setAttribute("aria-label", "حذف " + reminder.titleText);
  remove.addEventListener("click", () => {
    deletingReminder = reminder;
    document.querySelector("#delete-title").textContent = reminder.titleText;
    deleteDialog.showModal();
  });
  return card;
}

function renderReminders(message = "", editedIndex = -1) {
  const { reminders } = state;
  reminderFeedback.textContent = "";
  reminderList.after(reminderFeedback);
  reminderList.replaceChildren(...reminders.map(renderReminder));
  document.querySelector("#reminder-empty").hidden = reminders.length > 0;
  if (editedIndex >= 0) reminderList.children[editedIndex].append(reminderFeedback);
  reminderFeedback.textContent = message;
  updateUpcoming();
}

function reminderAnchor() {
  const { repeat, time } = reminderForm.elements;
  if (!editingReminder || editingReminder.repeat !== repeat.value ||
      (repeat.value === "once" && editingReminder.time !== time.value)) return localDay();
  return editingReminder.anchor || localDay();
}

function showRepeatHint() {
  const repeat = reminderForm.elements.repeat.value;
  const anchor = reminderAnchor();
  let hint = "";
  if (repeat === "once") hint = "لمرة واحدة بتاريخ " + dateFormat.format(new Date(anchor)) + ".";
  if (repeat === "weekly") hint = "يتكرر كل يوم " + weekday.format(new Date(anchor + "T12:00")) + ".";
  document.querySelector("#repeat-hint").textContent = hint;
}

function openReminderDialog(reminder = null) {
  editingReminder = reminder;
  reminderForm.reset();
  for (const field of reminderFields) {
    if (reminder) field.value = reminder[field.name];
    showDialogError(field, false);
  }
  document.querySelector("#reminder-dialog-title").textContent = reminder ? "تعديل التذكير" : "إضافة تذكير";
  showRepeatHint();
  reminderDialog.showModal();
  reminderDialog.scrollTop = 0;
}

addReminder.addEventListener("click", () => openReminderDialog());
reminderForm.addEventListener("input", showRepeatHint);
reminderForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!reminderDialog.open) return;
  let firstInvalid;
  for (const field of reminderFields) {
    const invalid = !field.value.trim() || !field.validity.valid;
    showDialogError(field, invalid);
    if (invalid && !firstInvalid) firstInvalid = field;
  }
  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }
  const values = Object.fromEntries(new FormData(reminderForm));
  values.titleText = values.titleText.trim();
  values.anchor = reminderAnchor();
  const reminders = [...state.reminders];
  const index = reminders.indexOf(editingReminder);
  if (editingReminder) reminders[index] = { ...editingReminder, ...values };
  else reminders.push({ ...values, id: newId(), enabled: true });
  if (!saveChanges({ reminders }, reminderForm.querySelector(".log-actions"))) return;
  reminderDialog.close();
  renderReminders(editingReminder ? "تم تحديث التذكير بنجاح." : "تمت إضافة التذكير بنجاح.", index);
  if (editingReminder) {
    const card = reminderList.children[index];
    card.querySelector(".edit-reminder").focus({ preventScroll: true });
    card.scrollIntoView({ block: "nearest" });
  } else {
    addReminder.focus({ preventScroll: true });
    reminderFeedback.scrollIntoView({ block: "center" });
  }
});

deleteDialog.querySelector("form").addEventListener("submit", event => {
  if (event.submitter?.value !== "delete") return;
  event.preventDefault();
  if (!deleteDialog.open) return;
  const reminders = state.reminders.filter(item => item.id !== deletingReminder.id);
  if (!saveChanges({ reminders }, deleteDialog.querySelector(".log-actions"))) return;
  deleteDialog.close();
  renderReminders("تم حذف التذكير.");
  addReminder.focus({ preventScroll: true });
  reminderFeedback.scrollIntoView({ block: "center" });
});

for (const button of dashboard.querySelectorAll('[data-screen="reminders"]')) {
  button.addEventListener("click", () => {
    remindersOpener = button;
    showScreen("reminders");
  });
}
document.querySelector("#reminders-back").addEventListener("click", () => {
  showScreen("home");
  remindersOpener.focus({ preventScroll: true });
  const target = remindersOpener.closest(".reminder") || remindersOpener;
  target.scrollIntoView({ block: "nearest" });
});

// S08 — Apply the saved preferences to the whole document.
const preferenceSwitches = settingsScreen.querySelectorAll("[data-preference]");
const sizeOptions = settingsScreen.querySelectorAll('[name="text-size"]');
const settingsFeedback = document.querySelector("#settings-feedback");
const previewMessage = document.querySelector("#preview-message");

document.querySelector("#preview-button").addEventListener("click", () => {
  previewMessage.textContent = "هذه معاينة لشكل الأزرار حسب إعدادات العرض المختارة.";
  previewMessage.scrollIntoView({ block: "nearest" });
});

function applySettings() {
  const { settings } = state;
  const root = document.documentElement;
  root.classList.toggle("theme-night", settings.night);
  root.classList.toggle("high-contrast", settings.contrast);
  root.dataset.size = settings.size;
  for (const button of preferenceSwitches) {
    updateSwitch(button, settings[button.dataset.preference]);
  }
  for (const option of sizeOptions) option.checked = option.value === settings.size;
  settingsFeedback.textContent = "";
}

function changeSettings(changes, target) {
  const settings = { ...state.settings, ...changes };
  const saved = saveChanges({ settings }, target);
  applySettings();
  return saved;
}

for (const button of preferenceSwitches) {
  button.addEventListener("click", () => {
    const key = button.dataset.preference;
    changeSettings({ [key]: !state.settings[key] }, button.closest(".card"));
  });
}
for (const option of sizeOptions) {
  option.addEventListener("change", () => {
    if (changeSettings({ size: option.value }, option.closest(".card"))) {
      option.scrollIntoView({ block: "nearest" });
    }
  });
}
document.querySelector("#reset-settings").addEventListener("click", () => {
  if (!changeSettings(defaultSettings, settingsFeedback)) return;
  settingsFeedback.textContent = "تمت استعادة الإعدادات الافتراضية.";
  settingsFeedback.scrollIntoView({ block: "nearest" });
});
applySettings();

function showScreen(name) {
  const screen = screens[name];
  if (!screen.hidden) return;
  saveError.remove();
  homeStatus.textContent = "";
  for (const panel of Object.values(screens)) panel.hidden = panel !== screen;
  const tab = navigation.querySelector('[data-screen="' + name + '"]');
  navigation.querySelector("[aria-current]")?.removeAttribute("aria-current");
  tab?.setAttribute("aria-current", "page");
  document.title = (tab || screen.querySelector("h1")).textContent.trim() + " | BabyCare";
  if (screen === dashboard) {
    updateUpcoming();
    tab.focus({ preventScroll: true });
    return;
  }

  if (screen === historyScreen) {
    historyDate.value = localDay();
    selectFilter(filters[0]);
  } else if (screen === sharingScreen) {
    caregiverFeedback.textContent = "";
    const recent = [...state.records].sort(newestFirst).slice(0, 3);
    const activities = document.querySelector("#shared-activities");
    activities.replaceChildren(...recent.map(record => renderRecord(record, true)));
    if (!recent.length) activities.textContent = "لا توجد سجلات رعاية بعد.";
  } else if (screen === remindersScreen) {
    renderReminders();
  } else if (screen === settingsScreen) {
    settingsFeedback.textContent = "";
    previewMessage.textContent = "";
  }
  screen.scrollTop = 0;
  screen.querySelector("h1").focus({ preventScroll: true });
}

for (const name of Object.keys(screens)) {
  const tab = navigation.querySelector('[data-screen="' + name + '"]');
  tab?.addEventListener("click", () => showScreen(name));
}
for (const back of document.querySelectorAll("#history-back, #sharing-back, #settings-back")) {
  back.addEventListener("click", () => showScreen("home"));
}
document.querySelector("#view-history").addEventListener("click", () => showScreen("history"));

// Connectivity is reported by the browser. The two test controls never change it.
// Only the offline test is sticky, so a reload cannot silently drain its queue.
const connectivity = {
  browserOnline: navigator.onLine,
  simulateOnline: false,
  phase: null,
  syncTimer: null,
  noticeTimer: null
};
const offlineConfirmation = "تم حفظ النشاط على جهازكِ، وستتم مزامنته عند عودة الاتصال.";
const connectionStatus = document.querySelector("#connection-status");
const connectionCards = document.querySelectorAll(".connection");
const pendingHelp = document.createElement("p");
pendingHelp.className = "pending-help";
pendingHelp.textContent = "سجلاتكِ محفوظة على جهازكِ، وستتم مزامنتها عند عودة الاتصال.";
historyScreen.querySelector('[data-connection="notice"]').before(pendingHelp);
const simulationButtons = document.querySelectorAll("[data-simulate]");
const localTimestamp = new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
  day: "numeric", month: "short", year: "numeric",
  hour: "numeric", minute: "2-digit", second: "2-digit"
});

function isOnline() {
  return !state.continuity.simulateOffline && (connectivity.simulateOnline || connectivity.browserOnline);
}

function announceConnection(message, visible = false) {
  clearTimeout(connectivity.noticeTimer);
  connectionStatus.classList.toggle("visually-hidden", !visible);
  connectionStatus.textContent = message;
  if (visible) {
    connectivity.noticeTimer = setTimeout(() => {
      connectionStatus.classList.add("visually-hidden");
      connectionStatus.textContent = "";
    }, 6000);
  }
}

function renderConnection(count, failed = false) {
  const { phase, browserOnline, simulateOnline } = connectivity;
  const { simulateOffline, lastSyncAt } = state.continuity;
  const offline = phase === "offline";
  const syncing = phase === "synchronizing";
  const network = offline ? "غير متصلة بالإنترنت" : "متصلة بالإنترنت";
  const summary = syncing ? "جارٍ المزامنة..." : count ? "بانتظار المزامنة" :
    offline ? "محفوظة على الجهاز" : "جميع السجلات متزامنة";
  const notice = simulateOffline || simulateOnline ? "الاتصال والمزامنة تجريبيان" : "المزامنة تجريبية فقط";
  const last = lastSyncAt ? localTimestamp.format(new Date(lastSyncAt)) : "لم تتم بعد";
  pendingHelp.hidden = count === 0;
  for (const card of connectionCards) {
    card.querySelector(".connection__network use").setAttribute("href", offline ? "#wifi-off" : "#wifi");
    card.querySelector(".connection__sync use").setAttribute("href",
      syncing ? "#syncing" : count ? "#pending-sync" : offline ? "#local-record" : "#synced");
    card.querySelector('[data-connection="network"]').textContent = network;
    card.querySelector('[data-connection="summary"]').textContent = summary;
    card.querySelector('[data-connection="last"] span').textContent = last;
    card.querySelector('[data-connection="count"] strong').textContent = count;
    card.querySelector('[data-connection="support"]').hidden = !offline;
    card.querySelector('[data-connection="notice"]').textContent = notice;
  }
  sharingScreen.querySelector(".shared-warning").hidden = !offline && !syncing && !failed;
  document.querySelector("#browser-state").textContent =
    "حالة المتصفح: " + (browserOnline ? "متصل بالإنترنت" : "غير متصل بالإنترنت");
  document.querySelector("#test-status").textContent = network + " · " + summary;
  for (const button of simulationButtons) {
    const pressed = button.dataset.simulate === "offline" ? simulateOffline : simulateOnline;
    button.setAttribute("aria-pressed", String(pressed));
  }
}

const isPending = record => record.syncStatus === "pending";

function updateConnection() {
  const previous = connectivity.phase;
  const count = state.records.filter(isPending).length;
  if (!isOnline()) {
    clearTimeout(connectivity.syncTimer);
    connectivity.syncTimer = null;
    connectivity.phase = "offline";
  } else if (count) {
    connectivity.phase = "synchronizing";
    if (connectivity.syncTimer === null) {
      connectivity.syncTimer = setTimeout(finishSimulation, 2200);
    }
  } else {
    connectivity.phase = "online";
  }
  renderConnection(count);
  if (previous !== connectivity.phase) {
    const status = document.querySelector("#test-status").textContent;
    announceConnection(status + ". المزامنة تجريبية فقط.");
  }
}

function finishSimulation() {
  connectivity.syncTimer = null;
  if (!isOnline()) return;
  // Use the latest state, including activities entered while the timer was running.
  // One local write commits both the badges and the timestamp. No records are sent.
  const records = state.records.map(record =>
    isPending(record) ? { ...record, syncStatus: "synced" } : record);
  const continuity = { ...state.continuity, lastSyncAt: new Date().toISOString() };
  connectivity.phase = "online";
  if (!saveChanges({ records, continuity }, null, true)) {
    renderConnection(state.records.filter(isPending).length, true);
    announceConnection("تعذّر حفظ حالة المزامنة التجريبية. ما زالت سجلاتكِ محفوظة على الجهاز بانتظار المزامنة.", true);
    return;
  }
  // Update visible cards in place without resetting filters, scroll position or focus.
  for (const badge of document.querySelectorAll('.record-sync[data-sync="pending"]')) {
    renderSyncBadge(badge, "synced");
  }
  if (homeStatus.textContent === offlineConfirmation) homeStatus.textContent = "";
  renderConnection(0);
  announceConnection("تمت مزامنة جميع السجلات بنجاح. (مزامنة تجريبية)", true);
}

for (const button of simulationButtons) {
  button.addEventListener("click", () => {
    const enable = button.getAttribute("aria-pressed") !== "true";
    const simulateOffline = enable && button.dataset.simulate === "offline";
    if (simulateOffline !== state.continuity.simulateOffline) {
      const continuity = { ...state.continuity, simulateOffline };
      if (!saveChanges({ continuity }, document.querySelector("#test-status"))) return;
    }
    connectivity.simulateOnline = enable && button.dataset.simulate === "online";
    updateConnection();
  });
}

function browserConnectionChanged(online) {
  connectivity.browserOnline = online;
  connectivity.simulateOnline = false;
  updateConnection();
}
window.addEventListener("offline", () => browserConnectionChanged(false));
window.addEventListener("online", () => browserConnectionChanged(true));
renderDrafts();
updateConnection();

// Opening index.html directly still works without service worker support.
if (window.isSecureContext && location.protocol !== "file:" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    // Local record keeping remains independent of the offline shell cache.
  });
}
