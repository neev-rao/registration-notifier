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
  
  // Fetch the course page to auto-detect field and level for batch queries
  let field = null;
  let level = null;
  let courseName = null;
  let professor = null;
  
  try {
    const response = await fetch(courseUrl);
    const text = await response.text();
    
    // Patterns to extract field (course prefix like C S, M, BIO)
    const fieldPatterns = [
      /([A-Z])\s+([A-Z])\s+\d{3}/i,               // "C S 376" with spaces
      /([A-Z]{2,4})\s+\d{3}/i,                    // "CS 376" no space
      /data-th="Course">\s*([A-Z]+)\s+\d+/i,      // data-th attribute
      /Course.*?:\s*([A-Z]{2,4})\s+\d+/i,         // Course: CS 376
    ];
    
    for (const pattern of fieldPatterns) {
      const match = text.match(pattern);
      if (match) {
        field = match[0].replace(/\d+/g, '').trim(); // Remove course number
        break;
      }
    }
    
    // Detect level from course number using UT's rank rules:
    // 01-19 = Lower, 20-79 = Upper, 80-99 = Graduate
    const levelMatch = text.match(/\b([A-Z]{2,4})\s+(\d{3})\b/i);
    if (levelMatch) {
      const courseNum = parseInt(levelMatch[2], 10);
      const rank = courseNum % 100; // Last two digits
      if (rank >= 80) level = 'G';
      else if (rank >= 20) level = 'U';
      else level = 'L';
    }
    
    // Extract course name
    const nameMatch = text.match(/([A-Z\s]+\d{3}\s+[A-Z\s]+)/i);
    if (nameMatch) {
      courseName = nameMatch[1].trim();
    }
    
    // Extract professor ("LAST, FIRST") - look specifically in instructor/faculty context
    // Avoid matching CSS keywords by checking the context around the match
    
    // Try to find instructor in table cell format: data-th="Instructor" 
    // Pattern: data-th="Instructor">...content...</td>
    const instructorCellMatch = text.match(/data-th="Instructor">\s*(?:<[^>]*>)*\s*([A-Z][A-Z\s]+,\s*[A-Z][A-Z\s]+)/i);
    if (instructorCellMatch) {
      professor = instructorCellMatch[1].trim();
    }
    
    // Fallback: look for pattern after "Instructor:" or "Faculty:" labels
    if (!professor) {
      const labelMatch = text.match(/(?:Instructor|Faculty):\s+([A-Z][A-Z]+(?:\s+[A-Z]+)*,\s*[A-Z][A-Z]+(?:\s+[A-Z]+)*)/i);
      if (labelMatch) {
        professor = labelMatch[1].trim();
      }
    }
    
    // Extra safety: exclude known false positives (CSS/HTML keywords)
    const blocklist = ['width', 'initial', 'normal', 'none', 'auto', 'fixed', 'absolute', 'relative', 'static', 'display', 'border'];
    if (professor && blocklist.some(keyword => professor.toLowerCase().includes(keyword))) {
      professor = null;
    }
    
    console.log(`Auto-detected: field=${field}, level=${level}, name=${courseName}, prof=${professor} for ${unique}`);
  } catch (e) {
    console.warn(`Could not auto-detect field/level for ${unique}:`, e);
  }
  
  const { courses = [] } = await chrome.storage.local.get('courses');
  
  const validCourses = courses.filter(c => c.url);

  const isDuplicate = validCourses.find(c => 
    c.unique === unique && 
    c.semester === semesterCode && 
    c.target === target
  );
  
  if (!isDuplicate) {
    validCourses.push({ 
      unique, 
      target, 
      url: courseUrl, 
      semester: semesterCode,
      field: field,
      level: level,
      name: courseName,
      professor: professor
    });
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
      
      // Build hover tooltip with course info
      const tooltip = course.name && course.professor 
        ? `${course.name} - ${course.professor}` 
        : (course.name || course.professor || '');
      
      item.innerHTML = `
      <span class="course-span" data-tooltip="${tooltip}"><strong>${course.unique}</strong> (${course.target})</span>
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