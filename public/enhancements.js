/* Extra UI and clocks for multiplayer chess. Loaded after the main game script. */
(() => {
  const $ = s => document.querySelector(s);
  const select = document.createElement('select');
  select.id = 'clockMode';
  select.setAttribute('aria-label', 'Multiplayer time control');
  select.style.cssText = 'font:inherit;color:inherit;background:#0c161c;border:1px solid #27414f;border-radius:8px;padding:.55rem .7rem';
  select.innerHTML = '<option value="0">Classic — no clock</option><option value="5">Blitz — 5 minutes</option><option value="10">Timed — 10 minutes</option><option value="15">Rapid — 15 minutes</option>';
  const create = $('#create');
  create.parentElement.insertBefore(select, create);

  const modal = document.createElement('div');
  modal.id = 'checkmatePopup';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'checkmateTitle');
  modal.style.cssText = 'display:none;position:fixed;inset:0;z-index:20;background:#02090dcc;align-items:center;justify-content:center;padding:1rem';
  modal.innerHTML = '<div style="width:min(100%,440px);text-align:center;background:#172a35;border:2px solid #ffb454;border-radius:18px;padding:2rem;box-shadow:0 20px 70px #000b"><div style="font-size:3rem;line-height:1">♚</div><h2 id="checkmateTitle" style="font-size:2rem;letter-spacing:.08em;color:#ffb454;margin:.7rem 0">CHECKMATE</h2><p id="checkmateMessage" style="font-size:1.15rem;margin:0 0 1.3rem"></p><button id="dismissCheckmate" class="pri">Back to game</button></div>';
  document.body.appendChild(modal);
  $('#dismissCheckmate').onclick = () => { modal.style.display = 'none'; };

  const clockBox = document.createElement('div');
  clockBox.id = 'multiplayerClock';
  clockBox.style.cssText = 'display:none;grid-template-columns:1fr 1fr;gap:.5rem;background:#0c161c;border-radius:10px;padding:.65rem .8rem;font-variant-numeric:tabular-nums';
  clockBox.innerHTML = '<div>White <strong id="whiteClock" style="display:block;font-size:1.35rem"></strong></div><div>Black <strong id="blackClock" style="display:block;font-size:1.35rem"></strong></div>';
  $('#side').insertBefore(clockBox, $('#moves'));

  let clockState = null, popupFor = null;
  const originalRender = render;
  render = function () {
    originalRender();
    const result = typeof over === 'string' && /checkmate/i.test(over) ? over : null;
    if (result && result !== popupFor) {
      popupFor = result;
      $('#checkmateMessage').textContent = result.replace(/^Checkmate\s*[—-]?\s*/i, '');
      modal.style.display = 'flex';
      $('#dismissCheckmate').focus();
    } else if (!result) {
      popupFor = null;
      modal.style.display = 'none';
    }
    const showClock = mode === 'net' && clockState && clockState.baseMs > 0;
    clockBox.style.display = showClock ? 'grid' : 'none';
    if (showClock) updateClocks();
  };

  function format(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  function updateClocks() {
    if (!clockState || !clockState.baseMs) return;
    const elapsed = clockState.active ? Math.max(0, Date.now() - clockState.lastAt) : 0;
    const white = Math.max(0, clockState.w - (clockState.active === 'w' ? elapsed : 0));
    const black = Math.max(0, clockState.b - (clockState.active === 'b' ? elapsed : 0));
    $('#whiteClock').textContent = format(white);
    $('#blackClock').textContent = format(black);
    $('#whiteClock').style.color = clockState.active === 'w' ? '#ffb454' : '';
    $('#blackClock').style.color = clockState.active === 'b' ? '#ffb454' : '';
  }
  setInterval(updateClocks, 250);

  create.onclick = async () => {
    $('#err').textContent = '';
    try {
      const response = await fetch('/api/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes: Number(select.value) })
      });
      const result = await response.json();
      if (!response.ok || !result.code) throw new Error('Could not create a room. Please try again.');
      connect(result.code);
    } catch (error) {
      $('#err').textContent = error.message || 'Could not reach the server. Is it running?';
    }
  };

  const originalOnState = onState;
  onState = function (data) {
    clockState = data.clock || null;
    originalOnState(data);
  };
  const originalConnect = connect;
  connect = function (code) {
    clockState = null;
    return originalConnect(code);
  };
})();
