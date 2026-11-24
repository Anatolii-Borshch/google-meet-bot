const LEAVE_CALL = /leave call/i;
const END_SCREEN_BUTTON = /^(rejoin|return to home screen)$/i;

async function isVisible(locator) {
  return locator.first().isVisible().catch(() => false);
}

class MeetCallState {
  constructor({ page }) {
    this.page = page;
  }

  leaveButton({ includeHidden = false } = {}) {
    return this.page.getByRole('button', { name: LEAVE_CALL, includeHidden });
  }

  async read() {
    const { page } = this;
    const endScreen = await isVisible(page.getByRole('button', { name: END_SCREEN_BUTTON }));
    const leaveAttached = (await this.leaveButton({ includeHidden: true }).count().catch(() => 0)) > 0;
    const leaveVisible = leaveAttached && (await isVisible(this.leaveButton()));
    const connected = await page.evaluate(() => window.__meetRecorderConnected?.() === true).catch(() => false);
    return {
      ended: endScreen && !leaveVisible,
      inCall: !endScreen && (leaveAttached || connected),
      controlsHidden: !leaveVisible && (leaveAttached || connected),
    };
  }

  async openDialogs() {
    return this.page
      .evaluate(() =>
        [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => (el.getAttribute('aria-label') || el.querySelector('h1, h2, [role="heading"]')?.textContent || '').trim().slice(0, 80))
          .filter(Boolean))
      .catch(() => []);
  }
}

module.exports = { MeetCallState, LEAVE_CALL };
