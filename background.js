const COURSE_URL = 'https://utdirect.utexas.edu/apps/registrar/course_schedule/20269/results/?ccyys=20269&search_type_main=FIELD&fos_fl=C%20S&level=U&x=66&y=19&next_unique=55475';
let isAlarmActive = false;

chrome.alarms.create('checkCourse', { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'checkCourse') {
    checkCourse();
  }
});

async function checkCourse() {
  try {
    const response = await fetch(COURSE_URL);
    const text = await response.text();
    
    if (text.includes("Log In") || text.includes("Duo Security")) {
      triggerLoginAlert();
      return;
    }

    // Looks for unique numbers and captures the status text following them.
    const coursesToWatch = [
      { unique: "55480", target: "open; reserved" }, // Test (always found)
      { unique: "55480", target: "waitlisted" } // Computer Vision
    ];

    coursesToWatch.forEach(course => {
      // This regex finds the unique number and looks ahead for the status in the next few characters
      const regex = new RegExp(`${course.unique}[\\s\\S]*?data-th="Status">\\s*([^<]+)`, "i");
      const match = text.match(regex);

      if (match) {
        const status = match[1].toLowerCase();
        if (status.includes(course.target)) {
          triggerAlert(course.unique, status);
        }
      }
    });

  } catch (error) {
    console.error("Fetch failed:", error);
  }
}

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

chrome.notifications.onClicked.addListener(() => {
  isAlarmActive = false;
  chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop-audio' });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'stop-alarm-request') {
    isAlarmActive = false;
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop-audio' });
  }
});

function triggerAlert(unique, status) {
  if (isAlarmActive) return;

  isAlarmActive = true;

  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icon.png',
    title: 'Class Opened!',
    message: `Unique ${unique} is now ${status}! Click here to stop the alarm.`,    
    priority: 2
  });
  
  playAlertSound('juice.mp3');
}

async function playAlertSound(file) {
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT']
  });

  if (existingContexts.length === 0) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Notification for course status'
    });
  }
  
  chrome.runtime.sendMessage({
    target: 'offscreen',
    type: 'play-audio',
    data: file 
  });
}