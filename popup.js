const uniqueInput = document.getElementById('uniqueInput');
const statusInput = document.getElementById('statusInput');
const addBtn = document.getElementById('addBtn');
const watchlistDiv = document.getElementById('watchlist');
const monitoringToggle = document.getElementById('monitoringToggle'); 
const soundToggle = document.getElementById('soundToggle');

// Load the watchlist and toggle state on startup
async function init() {
  const { isEnabled, isSoundEnabled } = await chrome.storage.local.get(['isEnabled', 
            'isSoundEnabled']);  
  monitoringToggle.checked = isEnabled !== false;
  soundToggle.checked = isSoundEnabled !== false;

  updateSoundToggleUI(monitoringToggle.checked);

  renderList();
}

init();

// Handle the on/off toggle
monitoringToggle.addEventListener('change', () => {
  const isEnabled = monitoringToggle.checked;
  chrome.storage.local.set({ isEnabled });
  
  updateSoundToggleUI(isEnabled);
  chrome.runtime.sendMessage({ type: 'toggle-monitoring', enabled: isEnabled });
  
  // If you turn it off, kill any ringing alarm
  if (!isEnabled) {
    chrome.runtime.sendMessage({ type: 'stop-alarm-request' });
  }
});

// Handle the sound toggle
soundToggle.addEventListener('change', () => {
  const isSoundEnabled = soundToggle.checked;
  chrome.storage.local.set({ isSoundEnabled });

  // If you turn it off, automatically kill sound
  if (!isSoundEnabled) {
    chrome.runtime.sendMessage({ type: 'stop-audio-only' });
  } else {
    chrome.runtime.sendMessage({ type: 'start-audio-only' });
  }
});

// Handle adding courses
addBtn.addEventListener('click', async () => {
  const unique = uniqueInput.value.trim();
  const target = statusInput.value;
  const year = document.getElementById('yearInput').value;
  const sem = document.getElementById('semesterInput').value;

  if (!unique) {
    return;
  }

  const semesterCode = `${year}${sem}`;
  const courseUrl = `https://utdirect.utexas.edu/apps/registrar/course_schedule/${semesterCode}/${unique}/`;
  const { courses = [] } = await chrome.storage.local.get('courses');
  
  const validCourses = courses.filter(c => c.url);

  const isDuplicate = validCourses.find(c => 
    c.unique === unique && 
    c.semester === semesterCode && 
    c.target === target
  );
  
  if (!isDuplicate) {
    validCourses.push({ unique, target, url: courseUrl, semester: semesterCode });
    await chrome.storage.local.set({ courses: validCourses });
    uniqueInput.value = '';
    renderList();
  }
});

// Handle rendering UI list
async function renderList() {
  const { courses = [] } = await chrome.storage.local.get('courses');
  watchlistDiv.innerHTML = '';

  courses.forEach((course, index) => {
    if (course.unique) {
      const item = document.createElement('div');
      item.className = 'course-item';
      item.innerHTML = `
      <span><strong>${course.unique}</strong> (${course.target})</span>
      <button class="remove-btn" data-index="${index}">Remove</button>
      `;
      watchlistDiv.appendChild(item);
    }
  });

  // Handle delete functionality
  document.querySelectorAll('.remove-btn').forEach(btn => {
    btn.onclick = async (e) => {
      const idx = e.target.getAttribute('data-index');
      const { courses = [] } = await chrome.storage.local.get('courses');
      courses.splice(idx, 1);
      await chrome.storage.local.set({ courses });
      renderList();
    };
  });
}

// Helper to update sound toggle when monitoring is toggled
function updateSoundToggleUI(isMonitoringEnabled) {
  const soundRow = soundToggle.closest('.toggle-row');
  if (!soundRow) return;

  if (isMonitoringEnabled) {
    soundRow.classList.remove('disabled');
    soundRow.style.opacity = "1";
    soundRow.style.pointerEvents = "auto";
  } else {
    soundRow.classList.add('disabled');
    soundRow.style.opacity = "0.5";
    soundRow.style.pointerEvents = "none";
  }
}