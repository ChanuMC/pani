// Keep these in sync with fusion/fusion_model.py thresholds
const TDS_SAFE_MAX = 500;
const TURBIDITY_SAFE_MAX = 5;
const PH_SAFE_MIN = 6.5;
const PH_SAFE_MAX = 8.5;
const DO_SAFE_MIN = 5.0;
const ORP_SAFE_MIN = 200;
const ORP_SAFE_MAX = 600;

// Gauge display ranges (just for pointer position, not safety logic)
const GAUGE_RANGES = {
  tds: [0, 1000],
  turbidity: [0, 15],
  ph: [0, 14],
  temperature: [0, 45],
  do: [0, 12],
  orp: [0, 800],
};

let historyChart = null;

function setGaugeDot(key, value) {
  const gaugeEl = document.querySelector(`.gauge[data-gauge="${key}"] .gauge-dot`);
  if (!gaugeEl) return;
  const [min, max] = GAUGE_RANGES[key] || [0, 100];
  let pct = 0;
  if (value != null && !isNaN(value)) {
    pct = (value - min) / (max - min);
    pct = Math.max(0, Math.min(1, pct));
  }
  const degrees = pct * 360;
  gaugeEl.setAttribute('transform', `rotate(${degrees} 60 60)`);
}

function flagCard(cardId, flagId, value, safeMax, unit) {
  const card = document.getElementById(cardId);
  const flag = document.getElementById(flagId);
  card.classList.remove('flag-danger');
  flag.textContent = '';

  if (value == null) return;
  if (value > safeMax) {
    card.classList.add('flag-danger');
    flag.textContent = `Above safe limit (${safeMax} ${unit})`;
  }
}

function flagMinCard(cardId, flagId, value, safeMin, unit) {
  const card = document.getElementById(cardId);
  const flag = document.getElementById(flagId);
  card.classList.remove('flag-danger');
  flag.textContent = '';

  if (value == null) return;
  if (value < safeMin) {
    card.classList.add('flag-danger');
    flag.textContent = `Below safe limit (${safeMin} ${unit})`;
  }
}

function flagRangeCard(cardId, flagId, value, min, max) {
  const card = document.getElementById(cardId);
  const flag = document.getElementById(flagId);
  card.classList.remove('flag-danger');
  flag.textContent = '';

  if (value == null) return;
  if (value < min || value > max) {
    card.classList.add('flag-danger');
    flag.textContent = `Outside safe range (${min}–${max})`;
  }
}

async function refreshSensorData() {
  try {
    const res = await fetch('/api/latest');
    const data = await res.json();
    const s = data.sensors;

    document.getElementById('tdsValue').textContent = s.tds ?? '—';
    document.getElementById('turbidityValue').textContent = s.turbidity ?? '—';
    document.getElementById('tempValue').textContent = s.temperature ?? '—';
    document.getElementById('phValue').textContent = s.ph ?? '—';
    document.getElementById('doValue').textContent = s.do ?? '—';
    document.getElementById('orpValue').textContent = s.orp ?? '—';

    setDummyButtonState(data.dummy_active);

    // Update the pill's label text without disturbing the status-dot span
    const pill = document.getElementById('sourcePill');
    const label = s.source + (s.timestamp ? ` · ${s.timestamp}` : '');
    let textNode = [...pill.childNodes].find(n => n.nodeType === Node.TEXT_NODE);
    if (textNode) {
      textNode.textContent = label;
    } else {
      pill.appendChild(document.createTextNode(label));
    }

    flagCard('tdsCard', 'tdsFlag', s.tds, TDS_SAFE_MAX, 'ppm');
    flagCard('turbidityCard', 'turbidityFlag', s.turbidity, TURBIDITY_SAFE_MAX, 'NTU');
    flagRangeCard('phCard', 'phFlag', s.ph, PH_SAFE_MIN, PH_SAFE_MAX);
    flagMinCard('doCard', 'doFlag', s.do, DO_SAFE_MIN, 'mg/L');
    flagRangeCard('orpCard', 'orpFlag', s.orp, ORP_SAFE_MIN, ORP_SAFE_MAX);

    setGaugeDot('tds', s.tds);
    setGaugeDot('turbidity', s.turbidity);
    setGaugeDot('temperature', s.temperature);
    setGaugeDot('ph', s.ph);
    setGaugeDot('do', s.do);
    setGaugeDot('orp', s.orp);
  } catch (err) {
    console.error('Failed to fetch sensor data', err);
  }
}

function setDummyButtonState(active) {
  const btn = document.getElementById('dummyToggleBtn');
  btn.classList.toggle('on', !!active);
  btn.textContent = active ? 'Dummy data: on' : 'Dummy data: off';
}

document.getElementById('dummyToggleBtn').addEventListener('click', async () => {
  const btn = document.getElementById('dummyToggleBtn');
  btn.disabled = true;
  try {
    const res = await fetch('/api/toggle-dummy', { method: 'POST' });
    const data = await res.json();
    setDummyButtonState(data.dummy_active);
    await refreshSensorData();
  } catch (err) {
    console.error('Failed to toggle dummy data', err);
  } finally {
    btn.disabled = false;
  }
});

async function refreshHistory() {
  try {
    const res = await fetch('/api/history');
    const history = await res.json();
    updateChart(history);
  } catch (err) {
    console.error('Failed to fetch history', err);
  }
}

function updateChart(history) {
  const emptyNote = document.getElementById('historyEmptyNote');
  const canvas = document.getElementById('historyChart');

  if (!history || history.length === 0) {
    emptyNote.style.display = 'block';
    canvas.style.display = 'none';
    return;
  }
  emptyNote.style.display = 'none';
  canvas.style.display = 'block';

  const labels = history.map(h => h.timestamp ? h.timestamp.split(' ')[1] : '');
  const tds = history.map(h => h.tds);
  const turbidity = history.map(h => h.turbidity);
  const temperature = history.map(h => h.temperature);
  const ph = history.map(h => h.ph);

  if (!historyChart) {
    const ctx = canvas.getContext('2d');
    historyChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'TDS (ppm)',
            data: tds,
            borderColor: '#2E6E9E',
            backgroundColor: 'transparent',
            tension: 0.3,
            yAxisID: 'y1',
          },
          {
            label: 'Turbidity (NTU)',
            data: turbidity,
            borderColor: '#C08A2E',
            backgroundColor: 'transparent',
            tension: 0.3,
            yAxisID: 'y',
          },
          {
            label: 'Temperature (°C)',
            data: temperature,
            borderColor: '#3D8B60',
            backgroundColor: 'transparent',
            tension: 0.3,
            yAxisID: 'y',
          },
          {
            label: 'pH',
            data: ph,
            borderColor: '#B3473C',
            backgroundColor: 'transparent',
            tension: 0.3,
            yAxisID: 'y',
          },
        ],
      },
      options: {
        responsive: true,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: '#132723', font: { family: 'Inter', size: 11 } } },
        },
        scales: {
          x: { ticks: { color: '#5E7C74', font: { size: 10 } }, grid: { color: '#D7E4DC' } },
          y: {
            position: 'left',
            ticks: { color: '#5E7C74' },
            grid: { color: '#D7E4DC' },
          },
          y1: {
            position: 'right',
            ticks: { color: '#5E7C74' },
            grid: { display: false },
          },
        },
      },
    });
  } else {
    historyChart.data.labels = labels;
    historyChart.data.datasets[0].data = tds;
    historyChart.data.datasets[1].data = turbidity;
    historyChart.data.datasets[2].data = temperature;
    historyChart.data.datasets[3].data = ph;
    historyChart.update();
  }
}

function renderVerdict(result) {
  const panel = document.getElementById('verdictPanel');
  const badge = document.getElementById('verdictBadge');
  const icon = document.getElementById('verdictIcon');
  const text = document.getElementById('verdictText');
  const list = document.getElementById('issuesList');

  panel.style.display = 'block';
  text.textContent = result.verdict;

  const styleMap = {
    'Safe': { cls: 'verdict-safe', icon: '✓' },
    'Needs Treatment': { cls: 'verdict-warn', icon: '⚠' },
    'Contaminated': { cls: 'verdict-danger', icon: '✕' },
  };
  const style = styleMap[result.verdict] || styleMap['Needs Treatment'];
  badge.className = 'verdict-badge ' + style.cls;
  icon.textContent = style.icon;

  list.innerHTML = '';
  if (result.issues && result.issues.length > 0) {
    result.issues.forEach(issue => {
      const li = document.createElement('li');
      li.textContent = issue;
      list.appendChild(li);
    });
  } else {
    const li = document.createElement('li');
    li.textContent = 'No issues detected — all readings within safe range.';
    list.appendChild(li);
  }
}

function renderImagePreview(result) {
  const wrap = document.getElementById('imagePreviewWrap');
  const img = document.getElementById('previewImg');
  const canvas = document.getElementById('overlayCanvas');
  const list = document.getElementById('detectionsList');

  wrap.style.display = 'block';
  img.src = result.image_url + '?t=' + Date.now(); // cache-bust

  const cvResult = result.cv_result || {};
  const detections = cvResult.detections || [];

  list.innerHTML = '';
  if (detections.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No contamination objects detected in image.';
    list.appendChild(li);
  } else {
    detections.forEach(d => {
      const li = document.createElement('li');
      li.textContent = `${d.class} — ${(d.confidence * 100).toFixed(0)}% confidence`;
      list.appendChild(li);
    });
  }

  img.onload = () => {
    const scaleX = img.clientWidth / (cvResult.image_width || img.naturalWidth);
    const scaleY = img.clientHeight / (cvResult.image_height || img.naturalHeight);

    canvas.width = img.clientWidth;
    canvas.height = img.clientHeight;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    detections.forEach(d => {
      const [x1, y1, x2, y2] = d.box || [0, 0, 0, 0];
      const bx = x1 * scaleX, by = y1 * scaleY;
      const bw = (x2 - x1) * scaleX, bh = (y2 - y1) * scaleY;

      ctx.strokeStyle = '#B3473C';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, bw, bh);

      const label = `${d.class} ${(d.confidence * 100).toFixed(0)}%`;
      ctx.font = '12px "JetBrains Mono", monospace';
      const textWidth = ctx.measureText(label).width;
      ctx.fillStyle = '#B3473C';
      ctx.fillRect(bx, by - 16, textWidth + 8, 16);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, bx + 4, by - 4);
    });
  };
}

async function runAnalysis(blob, submitBtn) {
  const errorBox = document.getElementById('analysisError');
  errorBox.textContent = '';

  const formData = new FormData();
  formData.append('image', blob, 'sample.jpg');

  const originalText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Analyzing…';

  try {
    const res = await fetch('/api/analyze-image', { method: 'POST', body: formData });
    const result = await res.json();

    if (result.error) {
      errorBox.textContent = result.error;
      return;
    }
    renderVerdict(result);
    renderImagePreview(result);
  } catch (err) {
    errorBox.textContent = 'Analysis failed. Check the server console.';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = originalText;
  }
}

document.getElementById('uploadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fileInput = document.getElementById('imageInput');
  const submitBtn = e.target.querySelector('button');
  if (!fileInput.files.length) return;
  await runAnalysis(fileInput.files[0], submitBtn);
});

// ---------- Tab switching ----------
const uploadTabBtn = document.getElementById('uploadTabBtn');
const webcamTabBtn = document.getElementById('webcamTabBtn');
const uploadForm = document.getElementById('uploadForm');
const webcamSection = document.getElementById('webcamSection');

let webcamStream = null;

function stopWebcam() {
  if (webcamStream) {
    webcamStream.getTracks().forEach(track => track.stop());
    webcamStream = null;
  }
  document.getElementById('startWebcamBtn').style.display = 'inline-block';
  document.getElementById('captureBtn').style.display = 'none';
}

uploadTabBtn.addEventListener('click', () => {
  uploadTabBtn.classList.add('active');
  webcamTabBtn.classList.remove('active');
  uploadForm.style.display = 'flex';
  webcamSection.style.display = 'none';
  stopWebcam();
});

webcamTabBtn.addEventListener('click', () => {
  webcamTabBtn.classList.add('active');
  uploadTabBtn.classList.remove('active');
  uploadForm.style.display = 'none';
  webcamSection.style.display = 'block';
});

document.getElementById('startWebcamBtn').addEventListener('click', async () => {
  const errorBox = document.getElementById('analysisError');
  errorBox.textContent = '';
  try {
    webcamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    document.getElementById('webcamVideo').srcObject = webcamStream;
    document.getElementById('startWebcamBtn').style.display = 'none';
    document.getElementById('captureBtn').style.display = 'inline-block';
  } catch (err) {
    errorBox.textContent = 'Could not access webcam. Check browser permissions.';
  }
});

document.getElementById('captureBtn').addEventListener('click', async (e) => {
  const video = document.getElementById('webcamVideo');
  const captureCanvas = document.createElement('canvas');
  captureCanvas.width = video.videoWidth;
  captureCanvas.height = video.videoHeight;
  captureCanvas.getContext('2d').drawImage(video, 0, 0);

  captureCanvas.toBlob(async (blob) => {
    await runAnalysis(blob, e.target);
  }, 'image/jpeg', 0.9);
});

refreshSensorData();
refreshHistory();
setInterval(refreshSensorData, 3000);
setInterval(refreshHistory, 5000);
