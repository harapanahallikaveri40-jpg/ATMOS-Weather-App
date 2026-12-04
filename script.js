
const API_BASE = "https://api.open-meteo.com/v1/forecast";
const GEO_API = "https://geocoding-api.open-meteo.com/v1/search";

let currentLocation = {
    name: "Bengaluru",
    latitude: 12.9716,
    longitude: 77.5946
};

let currentWeather = null;
let weatherMap = null;
let mapMarker = null;
let temperatureChart = null;
let toastTimer = null;
let activeWeatherAlerts = [];

const $ = id => document.getElementById(id);

let seenAlerts = new Set();

try {
    seenAlerts = new Set(
        JSON.parse(localStorage.getItem("atmos_seen_alerts") || "[]")
    );
} catch {
    seenAlerts = new Set();
}

function saveSeenAlerts() {
    localStorage.setItem(
        "atmos_seen_alerts",
        JSON.stringify([...seenAlerts])
    );
}

/* TOAST */

function showToast(message) {
    const toast = $("toast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2800);
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

/* WEATHER ICONS */

function getWeatherIcon(code, isDay = true) {
    if (code === 0) return isDay ? "🌤️" : "🌙";
    if ([1, 2].includes(code)) return isDay ? "🌤️" : "☁️";
    if (code === 3) return "☁️";
    if ([45, 48].includes(code)) return "🌫️";
    if ([51, 53, 55, 56, 57].includes(code)) return "🌦️";
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "🌧️";
    if ([71, 73, 75, 77, 85, 86].includes(code)) return "❄️";
    if ([95, 96, 99].includes(code)) return "⛈️";

    return "🌤️";
}

function getWeatherDescription(code) {
    const descriptions = {
        0: "Clear Sky",
        1: "Mainly Clear",
        2: "Partly Cloudy",
        3: "Overcast",
        45: "Fog",
        48: "Depositing Rime Fog",
        51: "Light Drizzle",
        53: "Moderate Drizzle",
        55: "Dense Drizzle",
        56: "Freezing Drizzle",
        57: "Heavy Freezing Drizzle",
        61: "Slight Rain",
        63: "Moderate Rain",
        65: "Heavy Rain",
        66: "Freezing Rain",
        67: "Heavy Freezing Rain",
        71: "Slight Snow",
        73: "Moderate Snow",
        75: "Heavy Snow",
        77: "Snow Grains",
        80: "Rain Showers",
        81: "Moderate Rain Showers",
        82: "Violent Rain Showers",
        85: "Snow Showers",
        86: "Heavy Snow Showers",
        95: "Thunderstorm",
        96: "Thunderstorm with Hail",
        99: "Severe Thunderstorm with Hail"
    };

    return descriptions[code] || "Weather Unavailable";
}

/* TEMPERATURE SETTINGS */

function getTemperature(value) {
    const unit = $("temperatureUnit")?.value || "celsius";

    if (unit === "fahrenheit") {
        return (value * 9 / 5) + 32;
    }

    return value;
}

function temperatureText(value) {
    const unit = $("temperatureUnit")?.value || "celsius";
    const symbol = unit === "fahrenheit" ? "F" : "C";

    return `${Math.round(getTemperature(value))}°${symbol}`;
}

/* DATE */

function updateDate() {
    const dateElement = $("dateText");
    if (!dateElement) return;

    dateElement.textContent = new Date().toLocaleDateString("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}

/* CITY SEARCH */

async function searchCity(city) {
    if (!city || !city.trim()) {
        showToast("Please enter a city name.");
        return;
    }

    try {
        showToast(`Searching for ${city}...`);

        const response = await fetch(
            `${GEO_API}?name=${encodeURIComponent(city.trim())}&count=1&language=en&format=json`
        );

        if (!response.ok) {
            throw new Error("City search failed.");
        }

        const result = await response.json();

        if (!result.results || result.results.length === 0) {
            showToast("City not found. Try another name.");
            return;
        }

        const place = result.results[0];

        currentLocation = {
            name: place.name,
            latitude: place.latitude,
            longitude: place.longitude
        };

        if ($("cityInput")) {
            $("cityInput").value = "";
        }

        await getWeather();

        showToast(`Showing weather for ${place.name}`);

    } catch (error) {
        console.error(error);
        showToast("Unable to find that city. Please try again.");
    }
}

/* WEATHER API */

async function getWeather() {
    try {
        const params = new URLSearchParams({
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,

            current: [
                "temperature_2m",
                "relative_humidity_2m",
                "apparent_temperature",
                "is_day",
                "precipitation",
                "rain",
                "showers",
                "weather_code",
                "cloud_cover",
                "wind_speed_10m",
                "wind_direction_10m",
                "uv_index"
            ].join(","),

            daily: [
                "weather_code",
                "temperature_2m_max",
                "temperature_2m_min",
                "precipitation_probability_max",
                "uv_index_max"
            ].join(","),

            timezone: "auto",
            forecast_days: "7"
        });

        const response = await fetch(`${API_BASE}?${params}`);

        if (!response.ok) {
            throw new Error("Weather service unavailable.");
        }

        const data = await response.json();

        if (!data.current || !data.daily) {
            throw new Error("Weather data unavailable.");
        }

        currentWeather = data;

        renderWeather(data);
        renderForecast(data);
        renderTemperatureChart(data);
        processWeatherAlerts(data);

        updateMapInformation(
            currentLocation.latitude,
            currentLocation.longitude,
            currentLocation.name
        );

        if (!$("map-section")?.classList.contains("hidden")) {
            updateWeatherMap(
                currentLocation.latitude,
                currentLocation.longitude,
                currentLocation.name
            );
        }

    } catch (error) {
        console.error(error);
        showToast("Could not load weather. Check your internet connection.");
    }
}

/* CURRENT WEATHER DISPLAY */

function renderWeather(data) {
    const weather = data.current;
    const daily = data.daily;

    if ($("cityName")) {
        $("cityName").textContent = currentLocation.name;
    }

    if ($("temperature")) {
        $("temperature").textContent = Math.round(
            getTemperature(weather.temperature_2m)
        );
    }

    const temperatureUnit = $("temperatureUnit")?.value || "celsius";

    const temperatureSymbol = temperatureUnit === "fahrenheit" ? "°F" : "°C";

    const temperatureSup = document.querySelector(".temperature sup");

    if (temperatureSup) {
        temperatureSup.textContent = temperatureSymbol;
    }

    if ($("weatherDescription")) {
        $("weatherDescription").textContent =
            getWeatherDescription(weather.weather_code);
    }

    if ($("weatherIcon")) {
        $("weatherIcon").textContent =
            getWeatherIcon(weather.weather_code, weather.is_day);
    }

    if ($("feelsLike")) {
        $("feelsLike").textContent =
            temperatureText(weather.apparent_temperature);
    }

    if ($("highLow")) {
        $("highLow").textContent =
            `${temperatureText(daily.temperature_2m_max[0])} / ${temperatureText(daily.temperature_2m_min[0])}`;
    }

    if ($("humidity")) {
        $("humidity").textContent = `${weather.relative_humidity_2m}%`;
    }

    if ($("humidityDetail")) {
        $("humidityDetail").textContent = `${weather.relative_humidity_2m}%`;
    }

    if ($("wind")) {
        $("wind").textContent = `${Math.round(weather.wind_speed_10m)} km/h`;
    }

    if ($("windDetail")) {
        $("windDetail").textContent = `${Math.round(weather.wind_speed_10m)} km/h`;
    }

    const uv = weather.uv_index ?? daily.uv_index_max[0] ?? "--";

    if ($("uv")) $("uv").textContent = uv;
    if ($("uvDetail")) $("uvDetail").textContent = uv;

    if ($("rainDetail")) {
        $("rainDetail").textContent =
            `${daily.precipitation_probability_max[0] ?? 0}%`;
    }

    updateDate();
}

/* 7-DAY FORECAST CARDS */

function renderForecast(data) {
    const forecast = data.daily;
    const container = $("forecastGrid");

    if (!container) return;

    container.innerHTML = "";

    forecast.time.forEach((date, index) => {
        const dayName = new Date(date + "T12:00:00")
            .toLocaleDateString("en-US", { weekday: "short" });

        const card = document.createElement("div");
        card.className = "forecast-card";

        card.innerHTML = `
            <p class="forecast-day">
                ${index === 0 ? "Today" : dayName}
            </p>

            <div class="forecast-icon">
                ${getWeatherIcon(forecast.weather_code[index])}
            </div>

            <p class="forecast-temp">
                ${temperatureText(forecast.temperature_2m_max[index])}
            </p>

            <p class="forecast-low">
                ${temperatureText(forecast.temperature_2m_min[index])}
            </p>

            <p class="forecast-rain">
                💧 ${forecast.precipitation_probability_max[index] ?? 0}%
            </p>
        `;

        container.appendChild(card);
    });
}

/* LIVE 7-DAY TEMPERATURE GRAPH */

function renderTemperatureChart(data) {
    const canvas = $("temperatureChart");

    if (!canvas) return;

    if (typeof Chart === "undefined") {
        console.error("Chart.js is not loaded.");
        return;
    }

    const daily = data.daily;

    const labels = daily.time.map((date, index) => {
        if (index === 0) return "Today";

        return new Date(date + "T12:00:00")
            .toLocaleDateString("en-US", { weekday: "short" });
    });

    const maxTemperatures = daily.temperature_2m_max.map(value =>
        Number(getTemperature(value).toFixed(1))
    );

    const minTemperatures = daily.temperature_2m_min.map(value =>
        Number(getTemperature(value).toFixed(1))
    );

    const unit = $("temperatureUnit")?.value || "celsius";
    const symbol = unit === "fahrenheit" ? "°F" : "°C";

    const ctx = canvas.getContext("2d");

    const maxGradient = ctx.createLinearGradient(0, 0, 0, 250);
    maxGradient.addColorStop(0, "rgba(255, 190, 90, 0.35)");
    maxGradient.addColorStop(1, "rgba(255, 190, 90, 0.01)");

    const minGradient = ctx.createLinearGradient(0, 0, 0, 250);
    minGradient.addColorStop(0, "rgba(90, 190, 255, 0.25)");
    minGradient.addColorStop(1, "rgba(90, 190, 255, 0.01)");

    if (temperatureChart) {
        temperatureChart.data.labels = labels;

        temperatureChart.data.datasets[0].data = maxTemperatures;
        temperatureChart.data.datasets[1].data = minTemperatures;

        temperatureChart.options.scales.y.title.text =
            `Temperature (${symbol})`;

        temperatureChart.update();
        return;
    }

    temperatureChart = new Chart(ctx, {
        type: "line",

        data: {
            labels,

            datasets: [
                {
                    label: "Maximum Temperature",

                    data: maxTemperatures,

                    borderColor: "#ffbd70",
                    backgroundColor: maxGradient,

                    borderWidth: 3,
                    fill: true,
                    tension: 0.4,

                    pointRadius: 5,
                    pointHoverRadius: 8,

                    pointBackgroundColor: "#ffbd70",
                    pointBorderColor: "#ffffff",
                    pointBorderWidth: 2
                },

                {
                    label: "Minimum Temperature",

                    data: minTemperatures,

                    borderColor: "#70c7ff",
                    backgroundColor: minGradient,

                    borderWidth: 3,
                    fill: true,
                    tension: 0.4,

                    pointRadius: 5,
                    pointHoverRadius: 8,

                    pointBackgroundColor: "#70c7ff",
                    pointBorderColor: "#ffffff",
                    pointBorderWidth: 2
                }
            ]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,

            interaction: {
                intersect: false,
                mode: "index"
            },

            plugins: {
                legend: {
                    display: true,

                    labels: {
                        color: "#ffffff",
                        usePointStyle: true,
                        padding: 20,
                        font: {
                            family: "DM Sans",
                            size: 12
                        }
                    }
                },

                tooltip: {
                    backgroundColor: "rgba(12, 30, 55, 0.95)",
                    titleColor: "#ffffff",
                    bodyColor: "#ffffff",
                    padding: 12,
                    cornerRadius: 10,

                    callbacks: {
                        label: context =>
                            `${context.dataset.label}: ${context.parsed.y}${symbol}`
                    }
                }
            },

            scales: {
                x: {
                    grid: {
                        display: false
                    },

                    ticks: {
                        color: "#ffffff",
                        font: {
                            family: "DM Sans"
                        }
                    }
                },

                y: {
                    beginAtZero: false,

                    title: {
                        display: true,
                        text: `Temperature (${symbol})`,
                        color: "#ffffff"
                    },

                    ticks: {
                        color: "#ffffff",
                        callback: value => `${value}${symbol}`
                    },

                    grid: {
                        color: "rgba(255,255,255,0.13)"
                    }
                }
            }
        }
    });

    const graphLabel = document.querySelector(".graph-label");

    if (graphLabel) {
        graphLabel.textContent = symbol;
    }
}

/* MAP */

function updateMapInformation(lat, lon, cityName) {
    if ($("mapCityName")) {
        $("mapCityName").textContent = cityName;
    }

    if ($("mapCoordinates")) {
        $("mapCoordinates").textContent =
            `Latitude: ${lat.toFixed(4)} | Longitude: ${lon.toFixed(4)}`;
    }
}

function updateWeatherMap(lat, lon, cityName) {
    updateMapInformation(lat, lon, cityName);

    if (typeof L === "undefined") {
        showToast("Map library is not loaded. Check your internet connection.");
        return;
    }

    if (!$("map")) return;

    if (!weatherMap) {
        weatherMap = L.map("map").setView([lat, lon], 11);

        L.tileLayer(
            "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
            {
                attribution: "&copy; OpenStreetMap contributors",
                maxZoom: 19
            }
        ).addTo(weatherMap);

        mapMarker = L.marker([lat, lon])
            .addTo(weatherMap)
            .bindPopup(`<strong>${escapeHTML(cityName)}</strong>`);

    } else {
        weatherMap.setView([lat, lon], 11);
        mapMarker.setLatLng([lat, lon]);
        mapMarker.setPopupContent(`<strong>${escapeHTML(cityName)}</strong>`);
    }

    setTimeout(() => {
        if (weatherMap) {
            weatherMap.invalidateSize();
            mapMarker.openPopup();
        }
    }, 300);
}

/* WEATHER ALERTS */

function createWeatherAlerts(data) {
    const weather = data.current;
    const daily = data.daily;

    const alerts = [];
    const city = currentLocation.name;
    const date = daily.time[0];

    const rainProbability =
        daily.precipitation_probability_max[0] ?? 0;

    const windSpeed = weather.wind_speed_10m ?? 0;
    const uvIndex = weather.uv_index ?? daily.uv_index_max[0] ?? 0;
    const code = weather.weather_code;

    if (rainProbability >= 60) {
        alerts.push({
            id: `${city}-rain-${date}`,
            title: "Rain Alert",
            message: `There is a ${rainProbability}% chance of rain in ${city} today. Consider carrying an umbrella.`
        });
    }

    if (windSpeed >= 50) {
        alerts.push({
            id: `${city}-wind-${date}`,
            title: "High Wind Alert",
            message: `Wind speeds are around ${Math.round(windSpeed)} km/h in ${city}. Take care outdoors.`
        });
    }

    if (uvIndex >= 8) {
        alerts.push({
            id: `${city}-uv-${date}`,
            title: "High UV Alert",
            message: `The UV index is ${uvIndex} in ${city}. Consider sun protection when outdoors.`
        });
    }

    if ([95, 96, 99].includes(code)) {
        alerts.push({
            id: `${city}-storm-${date}`,
            title: "Thunderstorm Alert",
            message: `Thunderstorm conditions are currently reported for ${city}. Stay indoors if possible.`
        });
    }

    if ([65, 67, 82].includes(code)) {
        alerts.push({
            id: `${city}-heavy-rain-${date}`,
            title: "Heavy Rain Alert",
            message: `Heavy rain conditions are currently reported for ${city}. Take care while travelling.`
        });
    }

    return alerts;
}

function updateAlertBadge(count) {
    const badge = $("alertBadge");
    if (!badge) return;

    if (count > 0) {
        badge.textContent = count;
        badge.classList.remove("hidden");
    } else {
        badge.textContent = "";
        badge.classList.add("hidden");
    }
}

function renderAlertList(alerts) {
    const list = $("notificationList");
    const noAlertsMessage = $("noAlertsMessage");

    if (!list) return;

    list.innerHTML = "";

    if (alerts.length === 0) {
        if (noAlertsMessage) {
            noAlertsMessage.classList.remove("hidden");
        }
        return;
    }

    if (noAlertsMessage) {
        noAlertsMessage.classList.add("hidden");
    }

    alerts.forEach(alert => {
        const item = document.createElement("div");
        item.className = "alert-item";

        const title = document.createElement("strong");
        title.textContent = `⚠️ ${alert.title}`;

        const message = document.createElement("p");
        message.textContent = alert.message;

        item.append(title, message);
        list.appendChild(item);
    });
}

function showAlertPopup(alerts) {
    if (!alerts.length) return;

    renderAlertList(alerts);

    $("notificationModal")?.classList.remove("hidden");

    alerts.forEach(alert => seenAlerts.add(alert.id));

    saveSeenAlerts();
    updateAlertBadge(0);
}

function processWeatherAlerts(data) {
    activeWeatherAlerts = createWeatherAlerts(data);

    const unseenAlerts = activeWeatherAlerts.filter(
        alert => !seenAlerts.has(alert.id)
    );

    updateAlertBadge(unseenAlerts.length);

    const notificationsEnabled =
        $("notificationsToggle")?.checked ?? true;

    if (unseenAlerts.length > 0 && notificationsEnabled) {
        showAlertPopup(unseenAlerts);
    }
}

function openAlerts() {
    renderAlertList(activeWeatherAlerts);

    $("notificationModal")?.classList.remove("hidden");

    activeWeatherAlerts.forEach(alert => seenAlerts.add(alert.id));

    saveSeenAlerts();
    updateAlertBadge(0);
}

function closeAlertModal() {
    $("notificationModal")?.classList.add("hidden");
}

/* CURRENT LOCATION */

function getCurrentLocation() {
    if (!navigator.geolocation) {
        showToast("Location is not supported by this browser.");
        return;
    }

    showToast("Getting your location...");

    navigator.geolocation.getCurrentPosition(
        async position => {
            currentLocation = {
                name: "My Current Location",
                latitude: position.coords.latitude,
                longitude: position.coords.longitude
            };

            await getWeather();
            showToast("Current location updated.");
        },

        error => {
            console.error(error);
            showToast("Location permission denied or unavailable.");
        },

        {
            enableHighAccuracy: true,
            timeout: 10000
        }
    );
}

/* NAVIGATION */

function showSection(sectionId) {
    const selectedSection = $(sectionId);

    if (!selectedSection) {
        console.error("Section not found:", sectionId);
        return;
    }

    document.querySelectorAll(".page-section").forEach(section => {
        section.classList.add("hidden");
    });

    selectedSection.classList.remove("hidden");

    document.querySelectorAll(".nav-item").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.section === sectionId
        );
    });

    if (sectionId === "map-section") {
        setTimeout(() => {
            updateWeatherMap(
                currentLocation.latitude,
                currentLocation.longitude,
                currentLocation.name
            );
        }, 200);
    }

    if (sectionId === "weather" && temperatureChart) {
        setTimeout(() => temperatureChart.resize(), 100);
    }

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}

/* SETTINGS */

function initializeSettings() {
    const temperatureUnit = $("temperatureUnit");

    const savedUnit = localStorage.getItem("atmos_temperature_unit");

    if (temperatureUnit) {
        if (savedUnit) {
            temperatureUnit.value = savedUnit;
        }

        temperatureUnit.addEventListener("change", () => {
            localStorage.setItem(
                "atmos_temperature_unit",
                temperatureUnit.value
            );

            if (currentWeather) {
                renderWeather(currentWeather);
                renderForecast(currentWeather);
                renderTemperatureChart(currentWeather);
            }

            showToast(
                temperatureUnit.value === "fahrenheit"
                    ? "Temperature changed to Fahrenheit."
                    : "Temperature changed to Celsius."
            );
        });
    }

    const notificationsToggle = $("notificationsToggle");

    const savedNotifications = localStorage.getItem("atmos_notifications");

    if (notificationsToggle) {
        if (savedNotifications !== null) {
            notificationsToggle.checked = savedNotifications === "on";
        }

        notificationsToggle.addEventListener("change", () => {
            localStorage.setItem(
                "atmos_notifications",
                notificationsToggle.checked ? "on" : "off"
            );

            if (notificationsToggle.checked && currentWeather) {
                processWeatherAlerts(currentWeather);
            }

            showToast(
                notificationsToggle.checked
                    ? "Notifications enabled."
                    : "Notifications disabled."
            );
        });
    }

    $("clearAlertsBtn")?.addEventListener("click", () => {
        seenAlerts.clear();
        saveSeenAlerts();

        updateAlertBadge(0);

        showToast("Viewed alert history cleared.");
    });
}

/* EVENT LISTENERS */

function initializeEvents() {
    $("searchBtn")?.addEventListener("click", () => {
        searchCity($("cityInput")?.value || "");
    });

    $("cityInput")?.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            searchCity($("cityInput").value);
        }
    });

    $("currentLocationBtn")?.addEventListener("click", getCurrentLocation);

    $("alertButton")?.addEventListener("click", openAlerts);

    $("closeModal")?.addEventListener("click", closeAlertModal);

    $("notificationModal")?.addEventListener("click", event => {
        if (event.target === $("notificationModal")) {
            closeAlertModal();
        }
    });

    document.querySelectorAll(".nav-item").forEach(button => {
        button.addEventListener("click", () => {
            showSection(button.dataset.section);
        });
    });
}

/* APPLICATION START */

async function initializeApp() {
    initializeEvents();
    initializeSettings();
    updateDate();

    await getWeather();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeApp);
} else {
    initializeApp();
}
