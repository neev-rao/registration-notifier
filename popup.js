const uniqueInput = document.getElementById('uniqueInput');
const statusInput = document.getElementById('statusInput');
const addBtn = document.getElementById('addBtn');
const watchlistDiv = document.getElementById('watchlist');
const stopBtn = document.getElementById('stopBtn');
const monitoringToggle = document.getElementById('monitoringToggle'); 

// Load the watchlist and toggle state on startup
async function init() {
  const { isEnabled } = await chrome.storage.local.get('isEnabled');
  monitoringToggle.checked = isEnabled !== false;
  renderList();
}

init();

// Handle the on/off toggle switch
monitoringToggle.addEventListener('change', () => {
  const isEnabled = monitoringToggle.checked;
  chrome.storage.local.set({ isEnabled });
  
  console.log(`Monitoring ${isEnabled ? 'Enabled' : 'Disabled'}`);

  // If you turn it off, automatically kill any ringing alarm
  if (!isEnabled) {
    chrome.runtime.sendMessage({ type: 'stop-alarm-request' });
  }
});

// Handle adding courses
addBtn.addEventListener('click', async () => {
  const unique = uniqueInput.value.trim();
  const target = statusInput.value;

  if (!unique) return;

  const { courses = [] } = await chrome.storage.local.get('courses');
  
  // Check if already exists
  const isDuplicate = courses.find(c => c.unique === unique && c.target === target);
  if (!isDuplicate) {
    courses.push({ unique, target });
    await chrome.storage.local.set({ courses });
    uniqueInput.value = '';
    renderList();
  }
});

// Handle rendering UI list
async function renderList() {
  const { courses = [] } = await chrome.storage.local.get('courses');
  watchlistDiv.innerHTML = '';

  courses.forEach((course, index) => {
    const item = document.createElement('div');
    item.className = 'course-item';
    item.innerHTML = `
      <span><strong>${course.unique}</strong> (${course.target})</span>
      <button class="remove-btn" data-index="${index}">Remove</button>
    `;
    watchlistDiv.appendChild(item);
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

// Handle stop button
stopBtn.onclick = () => {
  chrome.runtime.sendMessage({ type: 'stop-alarm-request' });
};