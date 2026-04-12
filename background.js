let isAlarmActive = false;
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

    for (const course of courses) {
      if (!course.url) {
        console.log(`Skipping legacy course ${course.unique} (No URL found)`);
        continue;
      }
      
      const response = await fetch(course.url);
      const text = await response.text();
      
      // Stop everything if we're logged out
      if (text.includes("Log In") || text.includes("Duo Security")) {
        triggerLoginAlert();
        return; 
      }

      // Looks for the unique and then the next 'Status' table cell
      const regex = new RegExp(`${course.unique}[\\s\\S]*?data-th="Status">\\s*([^<]+)`, "i");
      const match = text.match(regex);

      if (match) {
        const scrapedStatus = match[1].replace(/\s+/g, ' ').trim().toLowerCase();
        const targetStatus = course.target.toLowerCase();

        if (scrapedStatus === targetStatus) {
          triggerAlert(course.unique, scrapedStatus);
          break;
        }
      }
    }
  } catch (error) {
    console.error("Fetch failed:", error);
  }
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