const loginPanel = document.querySelector("#login-panel");
const managementPanel = document.querySelector("#management-panel");
const attendancePanel = document.querySelector("#attendance-panel");
const attendanceStatus = document.querySelector("#attendance-status");
const attendanceRecords = document.querySelector("#attendance-records");
const adminStatus = document.querySelector("#admin-status");
const loginForm = document.querySelector("#login-form");
const activityForm = document.querySelector("#activity-form");
const activityList = document.querySelector("#admin-activities");
const activityDateInput = document.querySelector("#activity-date");
const repeatModeInput = document.querySelector("#activity-repeat-mode");
const repeatUntilInput = document.querySelector("#activity-repeat-until");
const repeatUntilField = document.querySelector("#repeat-until-field");
const repeatUntilLabel = repeatUntilField.querySelector("label");
const selectedWeeksField = document.querySelector("#selected-weeks-field");
const selectedWeeksList = document.querySelector("#selected-weeks");
const saveActivityButton = document.querySelector("#save-activity");
const cancelEditButton = document.querySelector("#cancel-edit");
const supabaseSettings = window.CON_RECUERDOS_SUPABASE || {};
const supabaseConfigured = Boolean(supabaseSettings.url && supabaseSettings.anonKey);
const adminUserId = supabaseSettings.adminUserId || "";
let supabaseClient = null;
let currentUser = null;
let editingActivity = null;

function setStatus(message, isError = false) {
  adminStatus.textContent = message;
  adminStatus.classList.toggle("is-error", isError);
}

function getLocalDateString(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function getWeekStart(date) {
  const monday = new Date(date);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return getLocalDateString(monday);
}

function formatWeekRange(weekStart) {
  const start = new Date(`${weekStart}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const format = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long" });
  return `Semana del ${format.format(start)} al ${format.format(end)}`;
}

function renderSelectedWeeks(selectedDates = []) {
  const previouslySelected = new Set([
    ...selectedDates,
    ...Array.from(
      selectedWeeksList.querySelectorAll('input[name="selectedWeekStarts"]:checked'),
      (input) => input.value,
    ),
  ]);
  selectedWeeksList.replaceChildren();

  const startValue = activityDateInput.value;
  const endValue = repeatUntilInput.value;
  if (!startValue || !endValue || endValue < startValue) {
    const hint = document.createElement("p");
    hint.className = "admin-field-hint";
    hint.textContent = "Selecciona la fecha inicial y una fecha final para elegir semanas.";
    selectedWeeksList.append(hint);
    return;
  }

  let weekStart = new Date(`${getWeekStart(new Date(`${startValue}T00:00:00`))}T00:00:00`);
  const lastWeekStart = getWeekStart(new Date(`${endValue}T00:00:00`));
  while (getLocalDateString(weekStart) <= lastWeekStart) {
    const weekKey = getLocalDateString(weekStart);
    const label = document.createElement("label");
    label.className = "admin-week-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "selectedWeekStarts";
    checkbox.value = weekKey;
    checkbox.checked = previouslySelected.has(weekKey);
    const text = document.createElement("span");
    text.textContent = formatWeekRange(weekKey);
    label.append(checkbox, text);
    selectedWeeksList.append(label);
    weekStart.setDate(weekStart.getDate() + 7);
  }
}

function updateRepeatFields(selectedDates = []) {
  const isRepeating = repeatModeInput.value !== "none";
  repeatUntilField.hidden = !isRepeating;
  selectedWeeksField.hidden = repeatModeInput.value !== "selected";
  repeatUntilInput.required = repeatModeInput.value === "selected";
  repeatUntilLabel.textContent = repeatModeInput.value === "selected"
    ? "Fecha final (necesaria para elegir semanas)"
    : "Repetir hasta (opcional)";
  repeatUntilInput.min = activityDateInput.value;
  if (repeatModeInput.value === "selected") renderSelectedWeeks(selectedDates);
}

function resetActivityForm() {
  activityForm.reset();
  editingActivity = null;
  repeatModeInput.value = "none";
  activityDateInput.value = getLocalDateString();
  activityDateInput.min = getLocalDateString();
  repeatUntilInput.value = "";
  updateRepeatFields();
  saveActivityButton.textContent = "Añadir al calendario";
  cancelEditButton.hidden = true;
  document.querySelector("#management-title").textContent = "Nueva actividad";
}

function setAuthenticated(user) {
  const isAdmin = Boolean(user && user.id === adminUserId);
  currentUser = isAdmin ? user : null;
  loginPanel.hidden = isAdmin;
  managementPanel.hidden = !isAdmin;
  attendancePanel.hidden = !isAdmin;
}

function makeAttendanceRow(record) {
  const row = document.createElement("tr");
  const employeeCell = document.createElement("td");
  const employeeName = document.createElement("strong");
  employeeName.textContent = record.display_name || record.email || "Empleado";
  employeeCell.append(employeeName);

  if (record.email) {
    const employeeEmail = document.createElement("small");
    employeeEmail.textContent = record.email;
    employeeCell.append(employeeEmail);
  }

  const workDateCell = document.createElement("td");
  workDateCell.textContent = new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${record.work_date}T00:00:00`));

  const eventsCell = document.createElement("td");
  const eventNames = {
    entrada: "Entrada",
    pausa: "Pausa",
    "fin-pausa": "Fin de pausa",
    salida: "Salida",
  };
  eventsCell.textContent = (record.events || [])
    .map((event) => {
      const eventTime = new Intl.DateTimeFormat("es-ES", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(Number(event.at)));
      return `${eventNames[event.type] || event.type}: ${eventTime}`;
    })
    .join(" · ");

  row.append(employeeCell, workDateCell, eventsCell);
  return row;
}

async function loadAttendanceRecords() {
  if (!currentUser || currentUser.id !== adminUserId) return;

  attendanceStatus.textContent = "Cargando fichajes...";
  attendanceStatus.classList.remove("is-error");

  try {
    const { data, error } = await supabaseClient.rpc("get_all_attendance_days");
    if (error) throw error;

    if (data.length === 0) {
      const emptyRow = document.createElement("tr");
      const emptyCell = document.createElement("td");
      emptyCell.colSpan = 3;
      emptyCell.textContent = "Todavía no hay fichajes registrados.";
      emptyRow.append(emptyCell);
      attendanceRecords.replaceChildren(emptyRow);
    } else {
      attendanceRecords.replaceChildren(...data.map(makeAttendanceRow));
    }

    attendanceStatus.textContent = `${data.length} jornadas registradas.`;
  } catch (error) {
    console.error("No se pudieron cargar los fichajes del equipo:", error);
    attendanceStatus.textContent = `No se pudieron cargar los fichajes: ${error.message}`;
    attendanceStatus.classList.add("is-error");
  }
}

function makeActivityItem(activity) {
  const item = document.createElement("li");
  item.className = "admin-activity-item";

  const details = document.createElement("div");
  details.className = "admin-activity-details";

  const date = document.createElement("p");
  date.className = "admin-activity-date";
  const formattedDate = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${activity.activity_date}T00:00:00`));
  const recurrenceNames = {
    every: "Todas las semanas",
    odd: "Semanas impares",
    even: "Semanas pares",
    selected: `Semanas seleccionadas (${activity.selected_week_starts.length})`,
  };
  date.textContent = activity.repeat_weekly
    ? `${recurrenceNames[activity.repeat_mode] || recurrenceNames.every} desde el ${formattedDate}${activity.repeat_until ? ` hasta el ${new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${activity.repeat_until}T00:00:00`))}` : ""}`
    : formattedDate;

  const title = document.createElement("h3");
  title.textContent = `${activity.activity_time.slice(0, 5)} · ${activity.title}`;
  details.append(date, title);

  if (activity.description) {
    const description = document.createElement("p");
    description.textContent = activity.description;
    details.append(description);
  }

  const deleteButton = document.createElement("button");
  deleteButton.className = "admin-delete";
  deleteButton.type = "button";
  deleteButton.textContent = "Eliminar";
  deleteButton.setAttribute("aria-label", `Eliminar ${activity.title}`);
  deleteButton.addEventListener("click", () => deleteActivity(activity.id, activity.title));

  const actions = document.createElement("div");
  actions.className = "admin-activity-actions";
  const editButton = document.createElement("button");
  editButton.className = "admin-edit";
  editButton.type = "button";
  editButton.textContent = "Editar";
  editButton.setAttribute("aria-label", `Editar ${activity.title}`);
  editButton.addEventListener("click", () => editActivity(activity));
  actions.append(editButton, deleteButton);
  item.append(details, actions);
  return item;
}

async function loadActivities() {
  const today = getLocalDateString();
  const { data, error } = await supabaseClient
    .from("activities")
    .select("id, activity_date, activity_time, title, description, repeat_weekly, repeat_mode, repeat_until, selected_week_starts")
    .or(`activity_date.gte.${today},repeat_weekly.eq.true`)
    .order("activity_date", { ascending: true })
    .order("activity_time", { ascending: true })
    .limit(100);

  if (error) throw error;

  const items = data
    .filter((activity) => !activity.repeat_weekly || !activity.repeat_until || activity.repeat_until >= today)
    .map(makeActivityItem);
  if (items.length === 0) {
    const emptyMessage = document.createElement("li");
    emptyMessage.className = "admin-activity-empty";
    emptyMessage.textContent = "Todavía no hay actividades programadas.";
    items.push(emptyMessage);
  }
  activityList.replaceChildren(...items);
}

function editActivity(activity) {
  editingActivity = activity;
  activityForm.elements.title.value = activity.title;
  activityDateInput.value = activity.activity_date;
  activityDateInput.removeAttribute("min");
  activityForm.elements.time.value = activity.activity_time.slice(0, 5);
  activityForm.elements.description.value = activity.description || "";
  repeatModeInput.value = activity.repeat_weekly ? activity.repeat_mode || "every" : "none";
  repeatUntilInput.value = activity.repeat_until || "";
  updateRepeatFields(activity.selected_week_starts || []);
  saveActivityButton.textContent = "Guardar cambios";
  cancelEditButton.hidden = false;
  document.querySelector("#management-title").textContent = "Editar actividad";
  activityForm.scrollIntoView({ behavior: "smooth", block: "start" });
  activityForm.elements.title.focus();
}

async function deleteActivity(activityId, title) {
  if (!window.confirm(`¿Quieres eliminar la actividad «${title}»?`)) return;

  try {
    const { error } = await supabaseClient.from("activities").delete().eq("id", activityId);
    if (error) throw error;
    await loadActivities();
    setStatus("Actividad eliminada.");
  } catch (error) {
    console.error("No se pudo eliminar la actividad:", error);
    setStatus(`No se pudo eliminar la actividad: ${error.message}`, true);
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabaseClient) return;

  const submitButton = loginForm.querySelector('button[type="submit"]');
  const formData = new FormData(loginForm);
  submitButton.disabled = true;
  setStatus("Iniciando sesión...");

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: formData.get("email"),
      password: formData.get("password"),
    });
    if (error) throw error;

    if (data.user.id !== adminUserId) {
      await supabaseClient.auth.signOut();
      setAuthenticated(null);
      setStatus("Esta cuenta no tiene permisos para administrar la agenda.", true);
      return;
    }

    loginForm.reset();
    setAuthenticated(data.user);
    await loadActivities();
    await loadAttendanceRecords();
    setStatus("Sesión iniciada.");
  } catch (error) {
    console.error("No se pudo iniciar sesión o cargar las actividades:", error);
    setStatus(`No se pudo iniciar sesión o cargar las actividades: ${error.message}`, true);
  } finally {
    submitButton.disabled = false;
  }
});

activityForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabaseClient || !currentUser) return;

  const submitButton = activityForm.querySelector('button[type="submit"]');
  const formData = new FormData(activityForm);
  const date = String(formData.get("date"));
  const repeatMode = String(formData.get("repeatMode"));
  const repeatUntil = String(formData.get("repeatUntil") || "");
  const selectedWeekStarts = formData.getAll("selectedWeekStarts").map(String);
  if (date < getLocalDateString() && (!editingActivity || repeatMode === "none")) {
    setStatus("Elige hoy o una fecha futura para la actividad.", true);
    return;
  }
  if (repeatUntil && repeatUntil < date) {
    setStatus("La fecha final debe ser igual o posterior al inicio.", true);
    return;
  }
  if (repeatMode === "selected" && selectedWeekStarts.length === 0) {
    setStatus("Selecciona al menos una semana para la actividad.", true);
    return;
  }

  submitButton.disabled = true;
  setStatus(editingActivity ? "Guardando cambios..." : "Guardando actividad...");

  try {
    const activityData = {
      title: String(formData.get("title")).trim(),
      activity_date: date,
      activity_time: formData.get("time"),
      description: String(formData.get("description")).trim(),
      repeat_weekly: repeatMode !== "none",
      repeat_mode: repeatMode === "none" ? "every" : repeatMode,
      repeat_until: repeatMode === "none" ? null : repeatUntil || null,
      selected_week_starts: repeatMode === "selected" ? selectedWeekStarts : [],
      created_by: currentUser.id,
    };
    const { error } = editingActivity
      ? await supabaseClient.from("activities").update(activityData).eq("id", editingActivity.id)
      : await supabaseClient.from("activities").insert(activityData);
    if (error) throw error;

    const wasEditing = Boolean(editingActivity);
    resetActivityForm();
    await loadActivities();
    setStatus(wasEditing ? "Cambios guardados." : "Actividad publicada en el calendario.");
  } catch (error) {
    console.error("No se pudo guardar la actividad:", error);
    setStatus(`No se pudo guardar la actividad: ${error.message}`, true);
  } finally {
    submitButton.disabled = false;
  }
});

repeatModeInput.addEventListener("change", () => updateRepeatFields());
activityDateInput.addEventListener("change", () => updateRepeatFields());
repeatUntilInput.addEventListener("change", () => updateRepeatFields());
cancelEditButton.addEventListener("click", resetActivityForm);

document.querySelector("#refresh-activities").addEventListener("click", async () => {
  try {
    await loadActivities();
    setStatus("Lista actualizada.");
  } catch (error) {
    console.error("No se pudieron cargar las actividades:", error);
    setStatus(`No se pudieron cargar las actividades: ${error.message}`, true);
  }
});

document.querySelector("#refresh-attendance").addEventListener("click", loadAttendanceRecords);

document.querySelector("#sign-out").addEventListener("click", async () => {
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
    setAuthenticated(null);
    setStatus("Has cerrado sesión.");
  } catch (error) {
    console.error("No se pudo cerrar sesión:", error);
    setStatus(`No se pudo cerrar sesión: ${error.message}`, true);
  }
});

async function initializeAdmin() {
  if (!supabaseConfigured) {
    loginForm.querySelector('button[type="submit"]').disabled = true;
    setStatus("Falta vincular el proyecto Supabase. Sigue los pasos de configuración del README.", true);
    return;
  }

  if (!window.supabase?.createClient) {
    loginForm.querySelector('button[type="submit"]').disabled = true;
    setStatus("No se pudo cargar Supabase. Comprueba tu conexión e inténtalo de nuevo.", true);
    return;
  }

  try {
    supabaseClient = window.supabase.createClient(supabaseSettings.url, supabaseSettings.anonKey);
    activityDateInput.min = getLocalDateString();
    activityDateInput.value = getLocalDateString();
    updateRepeatFields();

    const { error: schemaError } = await supabaseClient
      .from("activities")
      .select("repeat_mode, repeat_until, selected_week_starts")
      .limit(0);
    if (schemaError?.code === "42703") {
      loginForm.querySelector('button[type="submit"]').disabled = true;
      setStatus("Falta aplicar la migración de actividades de README.md antes de gestionar la agenda.", true);
      return;
    }
    if (schemaError) throw schemaError;

    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    if (data.session) {
      if (data.session.user.id !== adminUserId) {
        await supabaseClient.auth.signOut();
        setStatus("Esta cuenta no tiene permisos para administrar la agenda.", true);
      } else {
        setAuthenticated(data.session.user);
        await loadActivities();
        await loadAttendanceRecords();
      }
    }

    supabaseClient.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setAuthenticated(null);
    });
  } catch (error) {
    console.error("No se pudo inicializar el panel de administración:", error);
    setStatus(`No se pudo conectar con Supabase: ${error.message}`, true);
  }
}

initializeAdmin();
