const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

// WMO weather interpretation codes -> human-readable label
const WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Thunderstorm with heavy hail',
};

const form = document.getElementById('search-form');
const input = document.getElementById('city-input');
const searchBtn = document.getElementById('search-btn');
const statusMsg = document.getElementById('status-msg');
const resultPanel = document.getElementById('result-panel');

function setStatus(message, isError = false) {
  statusMsg.textContent = message;
  statusMsg.classList.toggle('is-error', isError);
}

function setLoading(isLoading) {
  searchBtn.disabled = isLoading;
  searchBtn.textContent = isLoading ? 'Searching…' : 'Search';
}

/* ---------- fetch: city name -> coordinates ---------- */

async function fetchWithRetry(url, retries = 1) {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      const err = new Error(`Request failed (status ${res.status})`);
      err.status = res.status;
      throw err;
    }
    return res;
  } catch (err) {
    const isServerError = err.status === 502 || err.status === 503 || err.status === 504;
    if (isServerError && retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return fetchWithRetry(url, retries - 1);
    }
    throw err;
  }
}

async function geocodeCity(cityName) {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(cityName)}&count=1&language=en&format=json`;
  const res = await fetchWithRetry(url);
  const data = await res.json();

  // nested JSON: data.results is an array of location objects
  if (!data.results || data.results.length === 0) {
    throw new Error(`No city found matching "${cityName}"`);
  }

  const place = data.results[0];
  return {
    name: place.name,
    country: place.country,
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

/* ---------- fetch: coordinates -> current weather ---------- */

async function fetchWeather(lat, lon) {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
    timezone: 'auto',
  });

  const res = await fetchWithRetry(`${FORECAST_URL}?${params.toString()}`);
  const data = await res.json();

  // nested JSON: data.current holds the live readings, data.current_units holds their labels
  if (!data.current) {
    throw new Error('Unexpected response shape from weather API');
  }

  return data.current;
}

/* ---------- render (dynamic DOM from parsed JSON) ---------- */

function renderResult(place, current) {
  resultPanel.innerHTML = '';
  resultPanel.hidden = false;

  const head = document.createElement('div');
  head.className = 'result-panel__head';

  const cityBlock = document.createElement('div');
  const cityHeading = document.createElement('h2');
  cityHeading.id = 'result-city';
  cityHeading.className = 'result-city';
  cityHeading.textContent = place.name;
  const country = document.createElement('p');
  country.className = 'result-country';
  country.textContent = place.country || '';
  cityBlock.appendChild(cityHeading);
  cityBlock.appendChild(country);

  const tempBlock = document.createElement('div');
  const temp = document.createElement('div');
  temp.className = 'result-temp';
  temp.textContent = `${Math.round(current.temperature_2m)}°C`;
  const condition = document.createElement('div');
  condition.className = 'result-condition';
  condition.textContent = WEATHER_CODES[current.weather_code] || 'Unknown conditions';
  tempBlock.appendChild(temp);
  tempBlock.appendChild(condition);

  head.appendChild(cityBlock);
  head.appendChild(tempBlock);

  const metrics = document.createElement('div');
  metrics.className = 'metric-grid';

  const metricData = [
    { label: 'Temperature', value: `${current.temperature_2m}°C` },
    { label: 'Humidity', value: `${current.relative_humidity_2m}%` },
    { label: 'Wind speed', value: `${current.wind_speed_10m} km/h` },
  ];

  metricData.forEach(({ label, value }) => {
    const cell = document.createElement('div');
    cell.className = 'metric';
    const labelEl = document.createElement('div');
    labelEl.className = 'label';
    labelEl.textContent = label;
    const valueEl = document.createElement('div');
    valueEl.className = 'value';
    valueEl.textContent = value;
    cell.appendChild(labelEl);
    cell.appendChild(valueEl);
    metrics.appendChild(cell);
  });

  resultPanel.appendChild(head);
  resultPanel.appendChild(metrics);
}

/* ---------- orchestration + error handling ---------- */

async function handleSearch(cityName) {
  setLoading(true);
  setStatus('Searching…');
  resultPanel.hidden = true;

  try {
    const place = await geocodeCity(cityName);
    const current = await fetchWeather(place.latitude, place.longitude);
    renderResult(place, current);
    setStatus(`Showing results for ${place.name}${place.country ? ', ' + place.country : ''}`);
  } catch (err) {
    if (!navigator.onLine) {
      setStatus('You appear to be offline. Check your connection and try again.', true);
    } else if (err instanceof TypeError) {
      // fetch() throws TypeError on network failure (DNS, CORS, connection refused, etc.)
      setStatus('Network error — could not reach the weather service. Please try again.', true);
    } else if (err.status === 502 || err.status === 503 || err.status === 504) {
      setStatus('The weather service is temporarily unavailable. Please try again in a moment.', true);
    } else {
      setStatus(err.message, true);
    }
  } finally {
    setLoading(false);
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const city = input.value.trim();
  if (!city) return;
  handleSearch(city);
});