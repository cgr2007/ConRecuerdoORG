const CONTACT_EMAIL = "cgrpages@gmail.com";
const EMAILJS_SERVICE_ID = "service_rorf8ly";
const EMAILJS_TEMPLATE_ID = "template_stxo17c";
const EMAILJS_PUBLIC_KEY = "PHVOQi_NbyteqKrv_";
const SEND_COOLDOWN_MS = 5 * 60 * 1000;
const LAST_SEND_KEY = "con-recuerdos-last-successful-send";
let lastSuccessfulSendAt = 0;

const menuToggle = document.querySelector(".menu-toggle");
const mainNav = document.querySelector("#main-nav");
const contactForm = document.querySelector("#contact-form");
const calendarDays = document.querySelector("#calendar-days");
const monthTitle = document.querySelector("#month-title");
const calendarStatus = document.querySelector("#calendar-status");
const weeklyActivities = document.querySelector("#weekly-activities");
const weeklyScheduleNote = document.querySelector("#weekly-schedule-note");
const weeklyRange = document.querySelector("#weekly-range");
const weeklyStatus = document.querySelector("#weekly-status");
const calendarDayDetails = document.querySelector("#calendar-day-details");
const selectedDayTitle = document.querySelector("#selected-day-title");
const previousWeekButton = document.querySelector("#previous-week");
const currentWeekButton = document.querySelector("#current-week");
const nextWeekButton = document.querySelector("#next-week");
const supabaseSettings = window.CON_RECUERDOS_SUPABASE || {};
const supabaseConfigured = Boolean(supabaseSettings.url && supabaseSettings.anonKey);
const scheduledActivities = new Map([
  [1, [{ time: "10:00", name: "Memoria" }]],
  [3, [{ time: "16:00", name: "Manualidades" }]],
]);
let supabaseClient = null;
let legacyActivitiesSchema = false;
let calendarRequestId = 0;
let weeklyRequestId = 0;
let displayedMonth = new Date();
displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth(), 1);
let displayedWeekStart = new Date();
displayedWeekStart.setDate(displayedWeekStart.getDate() - ((displayedWeekStart.getDay() + 6) % 7));
let selectedCalendarDate = new Date();
selectedCalendarDate = new Date(selectedCalendarDate.getFullYear(), selectedCalendarDate.getMonth(), selectedCalendarDate.getDate());

if (supabaseConfigured && window.supabase?.createClient) {
  try {
    supabaseClient = window.supabase.createClient(supabaseSettings.url, supabaseSettings.anonKey);
  } catch (error) {
    console.error("No se pudo inicializar Supabase para el calendario:", error);
  }
}

function formatDatabaseDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function getWeekStart(date) {
  const monday = new Date(date);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function getIsoWeekNumber(date) {
  const thursday = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const weekday = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - weekday);
  const isoYear = thursday.getUTCFullYear();
  const januaryFourth = new Date(Date.UTC(isoYear, 0, 4));
  const firstMonday = new Date(januaryFourth);
  firstMonday.setUTCDate(januaryFourth.getUTCDate() - ((januaryFourth.getUTCDay() + 6) % 7));
  return Math.floor((thursday - firstMonday) / 604800000) + 1;
}

function renderWeeklySchedule(activitiesByDate, startDate) {
  weeklyActivities.replaceChildren();
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + 6);
  const formatRangeDate = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" });
  weeklyRange.textContent = `${formatRangeDate.format(startDate)} – ${formatRangeDate.format(endDate)}`;

  let eventCount = 0;
  for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + dayOffset);
    const activities = activitiesByDate.get(formatDatabaseDate(date)) || [];
    if (activities.length === 0) continue;

    const group = document.createElement("section");
    group.className = "weekly-day-group";
    const heading = document.createElement("h4");
    heading.className = "weekly-day-heading";
    heading.textContent = new Intl.DateTimeFormat("es-ES", {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(date);
    group.append(heading);

    activities.forEach((activity) => {
      eventCount += 1;
      const item = document.createElement("article");
      item.className = "weekly-activity";
      const time = document.createElement("span");
      time.className = "weekly-time";
      time.textContent = activity.time;
      const title = document.createElement("span");
      title.className = "weekly-name";
      title.textContent = activity.name;
      item.append(time, title);
      if (activity.description) {
        const description = document.createElement("p");
        description.className = "weekly-description";
        description.textContent = activity.description;
        item.append(description);
      }
      group.append(item);
    });
    weeklyActivities.append(group);
  }

  if (eventCount === 0) {
    const emptyMessage = document.createElement("p");
    emptyMessage.className = "weekly-empty";
    emptyMessage.textContent = "No hay actividades programadas para esta semana.";
    weeklyActivities.append(emptyMessage);
  }

  const participation = document.createTextNode("¿Quieres participar? ");
  const contactLink = document.createElement("a");
  contactLink.href = "#contacto";
  contactLink.textContent = "Hablemos";
  weeklyScheduleNote.replaceChildren(participation, contactLink);
  weeklyScheduleNote.append(document.createTextNode(" y te contamos cómo."));
}

async function getCalendarActivities(startDate, endDate) {
  const activitiesByDate = new Map();
  if (!supabaseConfigured) {
    for (let date = new Date(startDate); date <= endDate; date.setDate(date.getDate() + 1)) {
      const activities = scheduledActivities.get(date.getDay());
      if (activities) {
        activitiesByDate.set(formatDatabaseDate(date), activities.map(({ time, name }) => ({
          time,
          name,
          description: "",
        })));
      }
    }
    return { activitiesByDate };
  }

  if (!supabaseClient) {
    throw new Error("No se pudo inicializar el cliente de Supabase.");
  }

  const [oneOffResult, recurringResult] = await Promise.all([
    supabaseClient
      .from("activities")
      .select("activity_date, activity_time, title, description")
      .eq("repeat_weekly", false)
      .gte("activity_date", formatDatabaseDate(startDate))
      .lte("activity_date", formatDatabaseDate(endDate))
      .order("activity_time", { ascending: true }),
    supabaseClient
      .from("activities")
      .select(legacyActivitiesSchema
        ? "activity_date, activity_time, title, description"
        : "activity_date, activity_time, title, description, repeat_mode, repeat_until, selected_week_starts")
      .eq("repeat_weekly", true)
      .lte("activity_date", formatDatabaseDate(endDate))
      .order("activity_time", { ascending: true }),
  ]);

  if (oneOffResult.error) throw oneOffResult.error;
  let recurringActivities = recurringResult.data;
  if (recurringResult.error) {
    if (recurringResult.error.code !== "42703") throw recurringResult.error;
    legacyActivitiesSchema = true;
    const legacyResult = await supabaseClient
      .from("activities")
      .select("activity_date, activity_time, title, description")
      .eq("repeat_weekly", true)
      .lte("activity_date", formatDatabaseDate(endDate))
      .order("activity_time", { ascending: true });
    if (legacyResult.error) throw legacyResult.error;
    recurringActivities = legacyResult.data.map((activity) => ({
      ...activity,
      repeat_mode: "every",
      repeat_until: null,
      selected_week_starts: [],
    }));
  } else if (legacyActivitiesSchema) {
    recurringActivities = recurringActivities.map((activity) => ({
      ...activity,
      repeat_mode: "every",
      repeat_until: null,
      selected_week_starts: [],
    }));
  }

  oneOffResult.data.forEach((activity) => {
    const activities = activitiesByDate.get(activity.activity_date) || [];
    activities.push({
      time: activity.activity_time.slice(0, 5),
      name: activity.title,
      description: activity.description || "",
    });
    activitiesByDate.set(activity.activity_date, activities);
  });

  recurringActivities.forEach((activity) => {
    const activityStartDate = new Date(`${activity.activity_date}T00:00:00`);
    const startWeekday = activityStartDate.getDay();
    const selectedWeeks = new Set(activity.selected_week_starts || []);
    for (let date = new Date(startDate); date <= endDate; date.setDate(date.getDate() + 1)) {
      if (date < activityStartDate || date.getDay() !== startWeekday) continue;
      const dateKey = formatDatabaseDate(date);
      if (activity.repeat_until && dateKey > activity.repeat_until) continue;
      const repeatMode = activity.repeat_mode || "every";
      const weekStartKey = formatDatabaseDate(getWeekStart(date));
      if (repeatMode === "odd" && getIsoWeekNumber(date) % 2 === 0) continue;
      if (repeatMode === "even" && getIsoWeekNumber(date) % 2 !== 0) continue;
      if (repeatMode === "selected" && !selectedWeeks.has(weekStartKey)) continue;
      const activities = activitiesByDate.get(formatDatabaseDate(date)) || [];
      activities.push({
        time: activity.activity_time.slice(0, 5),
        name: activity.title,
        description: activity.description || "",
      });
      activitiesByDate.set(dateKey, activities);
    }
  });

  activitiesByDate.forEach((activities) => {
    activities.sort((first, second) => first.time.localeCompare(second.time));
  });

  return { activitiesByDate };
}

function renderSelectedDay(date, activitiesByDate) {
  const dateKey = formatDatabaseDate(date);
  const events = activitiesByDate.get(dateKey) || [];
  calendarDayDetails.querySelector(".calendar-day-instruction")?.remove();
  selectedDayTitle.textContent = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
  calendarDayDetails.querySelectorAll(".calendar-detail-activity, .calendar-detail-empty")
    .forEach((item) => item.remove());

  if (events.length === 0) {
    const emptyMessage = document.createElement("p");
    emptyMessage.className = "calendar-detail-empty";
    emptyMessage.textContent = "No hay actividades programadas para este día.";
    calendarDayDetails.append(emptyMessage);
    return;
  }

  events.forEach(({ time, name, description }) => {
    const item = document.createElement("article");
    item.className = "calendar-detail-activity";
    const title = document.createElement("strong");
    title.textContent = `${time} · ${name}`;
    item.append(title);
    if (description) {
      const detail = document.createElement("p");
      detail.textContent = description;
      item.append(detail);
    }
    calendarDayDetails.append(item);
  });
}

async function renderWeeklyAgenda() {
  const requestId = ++weeklyRequestId;
  const endDate = new Date(displayedWeekStart);
  endDate.setDate(endDate.getDate() + 6);
  weeklyStatus.textContent = "Cargando actividades...";
  try {
    const { activitiesByDate } = await getCalendarActivities(displayedWeekStart, endDate);
    if (requestId !== weeklyRequestId) return;
    renderWeeklySchedule(activitiesByDate, displayedWeekStart);
    weeklyStatus.textContent = "";
  } catch (error) {
    console.error("No se pudo cargar la agenda semanal:", error);
    if (requestId !== weeklyRequestId) return;
    weeklyActivities.replaceChildren();
    weeklyScheduleNote.textContent = "No se pudo cargar la agenda semanal. Inténtalo de nuevo más tarde.";
    weeklyStatus.textContent = "No se pudieron cargar las actividades.";
  }
}

async function renderCalendar() {
  const year = displayedMonth.getFullYear();
  const month = displayedMonth.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const firstVisibleDate = new Date(year, month, 1 - ((firstOfMonth.getDay() + 6) % 7));
  const lastVisibleDate = new Date(firstVisibleDate);
  lastVisibleDate.setDate(firstVisibleDate.getDate() + 41);
  const requestId = ++calendarRequestId;
  const today = new Date();
  const todayKey = formatDatabaseDate(today);
  const monthLabel = new Intl.DateTimeFormat("es-ES", {
    month: "long",
    year: "numeric",
  }).format(displayedMonth);
  monthTitle.textContent = monthLabel.charAt(0).toLocaleUpperCase("es-ES") + monthLabel.slice(1);
  calendarDays.replaceChildren();
  calendarStatus.textContent = "";

  let calendarData;
  try {
    calendarData = await getCalendarActivities(firstVisibleDate, lastVisibleDate);
  } catch (error) {
    console.error("No se pudieron cargar las actividades del calendario:", error);
    if (requestId === calendarRequestId) {
      calendarStatus.textContent = "No se pudieron cargar las actividades. Inténtalo de nuevo más tarde.";
      if (supabaseConfigured) {
        weeklyActivities.replaceChildren();
        weeklyScheduleNote.textContent = "No se pudo cargar la agenda semanal.";
      }
    }
    return;
  }
  if (requestId !== calendarRequestId) return;

  const weeks = [];
  let eventCount = 0;
  for (let weekIndex = 0; weekIndex < 6; weekIndex += 1) {
    const week = document.createElement("div");
    week.className = "calendar-week";
    week.setAttribute("role", "row");

    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      const date = new Date(firstVisibleDate);
      date.setDate(firstVisibleDate.getDate() + weekIndex * 7 + dayIndex);
      const events = calendarData.activitiesByDate.get(formatDatabaseDate(date)) || [];
      if (date.getMonth() === month) eventCount += events.length;
      const dateKey = formatDatabaseDate(date);
      const selectedDateKey = formatDatabaseDate(selectedCalendarDate);
      const day = document.createElement("div");
      day.className = "calendar-day";
      day.setAttribute("role", "gridcell");
      day.setAttribute("aria-selected", String(dateKey === selectedDateKey));

      if (date.getMonth() !== month) day.classList.add("is-outside");
      if (dateKey === todayKey) {
        day.classList.add("is-today");
        day.setAttribute("aria-current", "date");
      }
      if (dateKey === selectedDateKey) day.classList.add("is-selected");

      const dateLabel = new Intl.DateTimeFormat("es-ES", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(date);
      const eventLabel = events.map(({ time, name }) => `${time}, ${name}`).join("; ");
      const dayButton = document.createElement("button");
      dayButton.className = "calendar-day-button";
      dayButton.type = "button";
      dayButton.setAttribute("aria-pressed", String(dateKey === selectedDateKey));
      dayButton.setAttribute("aria-label", eventLabel ? `${dateLabel}: ${eventLabel}` : dateLabel);

      const dateNumber = document.createElement("span");
      dateNumber.className = "calendar-date";
      dateNumber.textContent = String(date.getDate());
      dayButton.append(dateNumber);

      events.forEach(({ time, name }) => {
        const event = document.createElement("span");
        event.className = "calendar-event";
        const eventTime = document.createElement("span");
        eventTime.className = "calendar-event-time";
        eventTime.textContent = time;
        event.append(eventTime, document.createTextNode(name));
        dayButton.append(event);
      });

      dayButton.addEventListener("click", () => {
        selectedCalendarDate = new Date(date);
        if (date.getMonth() !== displayedMonth.getMonth() || date.getFullYear() !== displayedMonth.getFullYear()) {
          displayedMonth = new Date(date.getFullYear(), date.getMonth(), 1);
          renderCalendar();
          return;
        }
        calendarDays.querySelectorAll(".calendar-day").forEach((calendarDay) => {
          const isSelected = calendarDay === day;
          calendarDay.classList.toggle("is-selected", isSelected);
          calendarDay.setAttribute("aria-selected", String(isSelected));
          calendarDay.querySelector(".calendar-day-button").setAttribute("aria-pressed", String(isSelected));
        });
        renderSelectedDay(selectedCalendarDate, calendarData.activitiesByDate);
      });
      day.append(dayButton);
      week.append(day);
    }
    weeks.push(week);
  }

  calendarDays.replaceChildren(...weeks);
  renderSelectedDay(selectedCalendarDate, calendarData.activitiesByDate);
  if (supabaseConfigured && eventCount === 0) {
    calendarStatus.textContent = "No hay actividades programadas para este mes.";
  }
}

document.querySelector("#previous-month").addEventListener("click", () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() - 1, 1);
  selectedCalendarDate = new Date(displayedMonth);
  renderCalendar();
});

document.querySelector("#next-month").addEventListener("click", () => {
  displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 1);
  selectedCalendarDate = new Date(displayedMonth);
  renderCalendar();
});

previousWeekButton.addEventListener("click", () => {
  displayedWeekStart.setDate(displayedWeekStart.getDate() - 7);
  renderWeeklyAgenda();
});

currentWeekButton.addEventListener("click", () => {
  displayedWeekStart = getWeekStart(new Date());
  renderWeeklyAgenda();
});

nextWeekButton.addEventListener("click", () => {
  displayedWeekStart.setDate(displayedWeekStart.getDate() + 7);
  renderWeeklyAgenda();
});

renderWeeklyAgenda();
renderCalendar();

menuToggle.addEventListener("click", () => {
  const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Abrir menú" : "Cerrar menú");
  mainNav.classList.toggle("is-open", !isOpen);
});

mainNav.addEventListener("click", (event) => {
  if (event.target.closest("a")) {
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Abrir menú");
    mainNav.classList.remove("is-open");
  }
});

contactForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const status = document.querySelector("#form-status");
  if (!EMAILJS_TEMPLATE_ID) {
    status.textContent = `Falta configurar la plantilla de EmailJS. Mientras tanto, escríbenos a ${CONTACT_EMAIL}.`;
    return;
  }

  try {
    const storedLastSend = localStorage.getItem(LAST_SEND_KEY);
    const storedTimestamp = storedLastSend === null ? 0 : Number(storedLastSend);
    if (storedLastSend !== null && !Number.isFinite(storedTimestamp)) {
      localStorage.removeItem(LAST_SEND_KEY);
    }

    const lastSend = Math.max(
      lastSuccessfulSendAt,
      Number.isFinite(storedTimestamp) ? storedTimestamp : 0,
    );
    const remaining = lastSend + SEND_COOLDOWN_MS - Date.now();
    if (remaining > 0) {
      const totalSeconds = Math.ceil(remaining / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      status.textContent = `Espera ${minutes} min ${seconds} s antes de volver a enviar un mensaje.`;
      return;
    }

  } catch (error) {
    console.error("No se pudo activar el límite de envíos:", error);
    status.textContent = "Este navegador no permite guardar el límite de envíos; no se ha enviado el mensaje.";
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  const formData = new FormData(form);
  submitButton.disabled = true;
  status.textContent = "Enviando mensaje...";

  try {
    const response = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: EMAILJS_SERVICE_ID,
        template_id: EMAILJS_TEMPLATE_ID,
        user_id: EMAILJS_PUBLIC_KEY,
        template_params: {
          name: formData.get("name"),
          title: formData.get("message"),
          to_email: formData.get("email"),
          reply_to: formData.get("email"),
        },
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`EmailJS respondió con HTTP ${response.status}: ${detail}`);
    }

    form.reset();
    lastSuccessfulSendAt = Date.now();
    try {
      localStorage.setItem(LAST_SEND_KEY, String(lastSuccessfulSendAt));
    } catch (error) {
      console.error("Se envió el correo, pero no se pudo actualizar el límite guardado:", error);
      status.textContent = "Tu mensaje se envió, pero no se pudo actualizar el límite de cinco minutos en este navegador.";
      return;
    }

    status.textContent = "Enviamos la confirmación a tu correo y una copia a la asociación. Podrás enviar otro mensaje dentro de 5 minutos.";
  } catch (error) {
    console.error("No se pudo enviar el mensaje:", error);
    const detail = error instanceof Error ? error.message : String(error);
    status.textContent = `No se pudo enviar: ${detail}. Puedes volver a intentarlo o escribirnos a ${CONTACT_EMAIL}.`;
  } finally {
    submitButton.disabled = false;
  }
});
