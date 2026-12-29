'use strict';

const status = document.getElementById('status');
const report = document.getElementById('report');
const copy = document.getElementById('copy');
const buttons = [...document.querySelectorAll('[data-probe]')];

async function send(message) {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  try {
    const state = await browser.tabs.sendMessage(tab.id, message);
    status.textContent = state.running ? `Running: ${state.progress}` : (state.report ? 'Done. Copy the report.' : 'Ready.');
    if (report.value !== state.report) report.value = state.report;
    copy.disabled = !state.report;
    for (const button of buttons) button.disabled = state.running;
  } catch {
    status.textContent = 'No answer from this tab. Open www.youtube.com, press F5 and try again.';
  }
}

for (const button of buttons) button.addEventListener('click', () => send({ start: button.dataset.probe }));
copy.addEventListener('click', async () => {
  await navigator.clipboard.writeText(report.value);
  status.textContent = 'Copied.';
});

send({});
setInterval(() => send({}), 700);
