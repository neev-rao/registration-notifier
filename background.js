// const COURSE_URL = 'https://utdirect.utexas.edu/apps/registrar/course_schedule/20269/results/?ccyys=20269&search_type_main=FIELD&fos_fl=C%20S&level=U&x=66&y=19&next_unique=55475';
const COURSE_URL = 'https://utdirect.utexas.edu/apps/registrar/course_schedule/20269/results/?search_type_main=COURSE&fos_cn=C%20S&course_number=%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20376&kw_referrer=Y&next_unique=55480';

let isAlarmActive = false;
let isLoopRunning = false; 

if (!isLoopRunning) {
  isLoopRunning = true;
  startMonitoring();
}

async function startMonitoring() {
  const data = await chrome.storage.local.get('isEnabled');
  const isEnabled = data.isEnabled !== false;

  if (!isEnabled) {
    console.log("Monitoring OFF. Sleeping...");
    // If the alarm is ringing but the user turned the switch off, kill the noise
    if (isAlarmActive) stopAlarm(); 
  } 
  else if (isAlarmActive) {
    console.log("Alarm is currently ringing. Skipping check until stopped.");
  } 
  else {
    console.log("Monitoring is ON. Running check...");
    await keepAlive();
    await checkCourse();
  }

  // 5 sec timeout
  setTimeout(startMonitoring, 5000);
}

async function checkCourse() {
  try {
    const response = await fetch(COURSE_URL);
    const text = await response.text();
    
    // Logout check
    if (text.includes("Log In") || text.includes("Duo Security")) {
      triggerLoginAlert();
      return;
    }

    const { courses = [] } = await chrome.storage.local.get('courses');
    
    if (courses.length === 0) {
      console.log("No courses in watchlist.");
      return;
    }

    courses.forEach(course => {
      // Looks for the unique and then the next 'Status' table cell
      const regex = new RegExp(`${course.unique}[\\s\\S]*?data-th="Status">\\s*([^<]+)`, "i");
      const match = text.match(regex);

      if (match) {
        const scrapedStatus = match[1].replace(/\s+/g, ' ').trim().toLowerCase();
        const targetStatus = course.target.toLowerCase();

        console.log(`Checking Unique ${course.unique}: Found "${scrapedStatus}", Want "${targetStatus}"`);

        if (scrapedStatus === course.target.toLowerCase()) {
          triggerAlert(course.unique, scrapedStatus);
        }
      } else {
        console.log(`Unique ${course.unique} not found on the page.`);
      }
    });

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
    message: 'Your UT session expired. Click here to stop the alarm and log back in.',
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
    message: `Unique ${unique} is now ${status}! Click here to stop the alarm.`,    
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

// Listener for clicking the desktop notification
chrome.notifications.onClicked.addListener(() => {
  stopAlarm();
});

// Listener for clicking toggle buttons
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'stop-alarm-request') {
    stopAlarm();
  }
  if (msg.type === 'stop-audio-only') {
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop-audio' });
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