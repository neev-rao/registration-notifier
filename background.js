let isAlarmActive = false;
let activeAlarmUnique = null; // Tracks which course triggered the alarm, if any
let isLoopRunning = false; 

chrome.alarms.clearAll();

if (!isLoopRunning) {
  isLoopRunning = true;
  startMonitoring();
}

async function startMonitoring() {
  const data = await chrome.storage.local.get('isEnabled');
  const isEnabled = data.isEnabled !== false;

  if (!isEnabled) {
    // If the alarm is ringing but the user turned the switch off, kill the noise
    if (isAlarmActive) stopAlarm(); 
  } 
  else if (isAlarmActive) {
  } 
  else {
    await keepAlive();
    await checkCourse();
  }

  // 5 sec timeout
  setTimeout(startMonitoring, 5000);
}

async function checkCourse() {
  try {
    const { courses = [] } = await chrome.storage.local.get('courses');
    
    if (courses.length === 0) {
      console.log("No courses in watchlist.");
      return;
    }

    // Group courses by (semester, field, level) for batch fetching
    const batches = groupCoursesByFilter(courses);
    console.log(`Grouped ${courses.length} courses into ${batches.length} batches`);
    
    for (const batch of batches) {
      await fetchBatch(batch);
    }
  } catch (error) {
    console.error("Check course failed:", error);
  }
}

// Group courses by filter combination (semester + field + level)
function groupCoursesByFilter(courses) {
  const batches = [];
  
  for (const course of courses) {
    if (!course.unique) continue;
    
    // Determine batch key: use filter if available, otherwise individual
    let batchKey;
    let baseUrl;
    let isLegacy = false;
    
    if (course.field && course.level) {
      // Batch mode: group by field+level
      // Build correct UT Direct filter URL
      // UT uses + for spaces: "C S" -> "C+S"
      const encodedField = course.field.replace(/\s/g, '+');
      batchKey = `${course.semester}|${course.field}|${course.level}`;
      baseUrl = `https://utdirect.utexas.edu/apps/registrar/course_schedule/${course.semester}/results/?ccyys=${course.semester}&search_type_main=FIELD&fos_fl=${encodedField}&level=${course.level}&x=60&y=3`;
    } else {
      // Legacy mode: individual URL (each course gets its own batch)
      batchKey = `legacy|${course.unique}|${course.semester}`;
      baseUrl = course.url;
      isLegacy = true;
    }
    
    let batch = batches.find(b => b.key === batchKey);
    if (!batch) {
      batch = { 
        key: batchKey, 
        baseUrl, 
        semester: course.semester,
        field: course.field,
        level: course.level,
        isLegacy,
        targets: [] 
      };
      batches.push(batch);
    }
    
    batch.targets.push({
      unique: course.unique,
      target: course.target.toLowerCase()
    });
  }
  
  return batches;
}

// Fetch a batch of courses using filter URL with pagination
async function fetchBatch(batch) {
  let url = batch.baseUrl;
  let pageCount = 0;
  const maxPages = 10; // Safety limit to prevent infinite loops
  
  const seenNext = new Set();
  while (url && pageCount < maxPages) {
    pageCount++;
    console.log(`Fetching batch page ${pageCount}: ${url}`);
    
    try {
      const response = await fetch(url);
      const text = await response.text();
      
      // Check for login expiry
      if (text.includes("Log In") || text.includes("Duo Security")) {
        triggerLoginAlert();
        return;
      }
      
      // Parse all courses from this page
      const pageCourses = parseCourseTable(text);
      
      if (pageCourses.length === 0) {
        console.log("No courses found on page, ending pagination");
        break;
      }
      
      // Check each parsed course against our targets
      for (const parsedCourse of pageCourses) {
        const match = batch.targets.find(t => t.unique === parsedCourse.unique);
        if (match && parsedCourse.status === match.target) {
          triggerAlert(parsedCourse.unique, parsedCourse.status);
          return; // Stop after first alert
        }
      }
      
      // For legacy (individual) courses, only check first page
      if (batch.isLegacy) {
        console.log("Legacy course - only checking first page");
        break;
      }
      
      // Extract next_unique for pagination (batch mode only)
      const nextUnique = extractNextUnique(text);
      if (nextUnique) {
        if (seenNext.has(nextUnique)) {
          console.log(`Repeated next_unique ${nextUnique} meaning reached end, ending pagination`);
          break;
        }
        seenNext.add(nextUnique);

        // Remove any existing next_unique/previous_unique params before adding new one
        let baseUrl = url.split('?')[0];
        let params = new URLSearchParams(url.split('?')[1] || '');
        params.delete('next_unique');
        params.delete('previous_unique');
        params.set('next_unique', nextUnique);
        url = `${baseUrl}?${params.toString()}`;
      } else {
        url = null; // No more pages
      }
      
    } catch (error) {
      console.error(`Fetch failed for batch page ${pageCount}:`, error);
      break;
    }
  }
  
  if (pageCount >= maxPages) {
    console.warn(`Reached max pages (${maxPages}) for batch`);
  }
}

// Parse course table from HTML response (results page format)
function parseCourseTable(html) {
  const courses = [];
  
  // Match rows with unique in <a> tag and status
  // Format: <td data-th="Unique"><a href="...">55305</a></td>...<td data-th="Status">Open</td>
  const rowRegex = /data-th="Unique">\s*<a[^>]*>(\d+)<\/a>[\s\S]*?data-th="Status">\s*([^<]+)/gi;
  let match;
  
  while ((match = rowRegex.exec(html)) !== null) {
    courses.push({
      unique: match[1],
      status: match[2].replace(/\s+/g, ' ').trim().toLowerCase()
    });
  }
  
  return courses;
}

// Extract next_unique cursor from pagination links
function extractNextUnique(html) {
  // Find the actual "Next" pagination link if present
  const nextLinkMatch = html.match(/<a[^>]+href="[^"]*[?&]next_unique=(\d+)[^"]*"[^>]*>\s*(?:Next|›|&gt;|»)?\s*<\/a>/i);
  if (nextLinkMatch) {
    return nextLinkMatch[1];
  }

  // Fallback to the last next_unique in the page if the link text isn't available
  const matches = [...html.matchAll(/next_unique=(\d+)/gi)];
  return matches.length ? matches[matches.length - 1][1] : null;
}

// ALARM TRIGGER FUNCTIONS
function triggerLoginAlert() {
  if (isAlarmActive) return;
  isAlarmActive = true;

  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icon.png',
    title: 'ACTION REQUIRED: Logged Out',
    message: 'Your UT session expired. Please log back in to resume monitoring.',
    priority: 2
  });

  playAlertSound('juice.mp3'); 
}

async function triggerAlert(unique, status) {
  if (isAlarmActive) {
    return;
  }
  isAlarmActive = true;
  activeAlarmUnique = unique;

  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icon.png',
    title: 'Class Opened!',
    message: `Unique ${unique} is now ${status}!`,    
    priority: 2
  });
  
  const { isSoundEnabled = true } = await chrome.storage.local.get('isSoundEnabled');
  if (isSoundEnabled) {
    playAlertSound('juice.mp3');
  }
}

// STOP ALARM LOGIC
function stopAlarm() {
  isAlarmActive = false;
  activeAlarmUnique = null;
  chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop-audio' });
  console.log("Alarm stopped by user.");
}

// // Listener for clicking the desktop notification
// chrome.notifications.onClicked.addListener(() => {
//   stopAlarm();
// });

// Listener for clicking toggle buttons
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'stop-alarm-request') {
    stopAlarm();
  }
  if (msg.type === 'stop-audio-only') {
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop-audio' });
  }
  if (msg.type === 'start-audio-only') {
    if (isAlarmActive) {
      playAlertSound('juice.mp3');
    }
  }
  if (msg.type === 'course-removed') {
    if (isAlarmActive && activeAlarmUnique === msg.unique) {
      stopAlarm();
    }
  }
  if (msg.type === 'toggle-monitoring' && msg.enabled) {
    if (!isLoopRunning) {
      isLoopRunning = true;
      startMonitoring();
    }
  }
});

// HELPERS
async function playAlertSound(file) {
  await keepAlive();
  chrome.runtime.sendMessage({
    target: 'offscreen',
    type: 'play-audio',
    data: file 
  });
}

// Keeps the invisible "offscreen" document alive, 
// which in turn keeps the Service Worker from sleeping.
async function keepAlive() {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT']
  });

  if (existingContexts.length === 0) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Monitoring course status and playing alerts'
    });
  }
}