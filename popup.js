document.getElementById('stopBtn').addEventListener('click', () => {
  // Tell the background script to kill the noise
  chrome.runtime.sendMessage({ type: 'stop-alarm-request' });
  window.close(); // Close the little popup window
});