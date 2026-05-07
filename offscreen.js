let audio = null;
// Listen for messages from the background script
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'offscreen') return;

  if (msg.type === 'play-audio') {
    // If audio is already playing, don't start a second layer
    if (!audio) {
      audio = new Audio(msg.data);
      audio.loop = true; // loops forever
      audio.play().catch(e => console.error("Playback failed:", e));
    }
  }

  if (msg.type === 'stop-audio') {
    if (audio) {
      audio.pause();
      audio = null;
      window.close(); 
    }
  }
});