/* Extra UI and clocks for chess. Supports both multiplayer and computer games. */
(() => {
  const $ = s => document.querySelector(s);

  function makeSelect(id, label) {
    const select = document.createElement('select');
    select.id = id;
    select.setAttribute('aria-label', label);
    select.style.cssText = 'font:inherit;color:inherit;background:#0c161c;border:1px solid #27414f;border-radius:8px;padding:.55rem .7rem';
    select.innerHTML = '<option value="0">Classic — no clock</option><option value="5">Blitz — 5 minutes</option><option value="10">Timed — 10 minutes</option><option value="15">Rapid — 15 minutes</option>';
    return select;
  }

  const multiplayerSelect = makeSelect('clockMode', 'Multiplayer time control');
  $('#create').parentElement.insertBefore(multiplayerSelect, $('#create'));

  const computerSelect = makeSelect('computerClockMode', 'Computer time control');
  $('#startAI').parentElement.insertBefore(computerSelect, $('#startAI'));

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
  clockBox.id = 'gameClock';
  clockBox.style.cssText = 'display:none;grid-template-columns:1fr 1fr;gap:.5rem;background:#0c161c;border-radius:10px;padding:.65rem .8rem;font-variant-numeric:tabular-nums';
  clockBox.innerHTML = '<div>White <strong id="whiteClock" style="display:block;font-size:1.35rem"></strong></div><div>Black <strong id="blackClock" style="display:block;font-size:1.35rem"></strong></div>';
  $('#side').insertBefore(clockBox, $('#moves'));

  let multiplayerClock = null, popupFor = null, aiClock = null, aiClockTimer = null;

  function format(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function stopAiClock() {
    if (aiClockTimer) clearInterval(aiClockTimer);
    aiClockTimer = null;
  }

  function aiActiveColor() {
    if (!aiClock || aiClock.finished || over) return null;
    return G.t === 1 ? 'w' : 'b';
  }

  function updateAiClocks() {
    if (!aiClock) return;
    const now = Date.now(), active = aiActiveColor();
    const elapsed = active ? now - aiClock.lastAt : 0;
    const white = Math.max(0, aiClock.w - (active === 'w' ? elapsed : 0));
    const black = Math.max(0, aiClock.b - (active === 'b' ? elapsed : 0));

    $('#whiteClock').textContent = format(white);
    $('#blackClock').textContent = format(black);
    $('#whiteClock').style.color = active === 'w' ? '#ffb454' : '';
    $('#blackClock').style.color = active === 'b' ? '#ffb454' : '';

    if (!over && active && (active === 'w' ? white : black) <= 0) {
      aiClock.finished = true;
      over = (active === 'w' ? 'Black' : 'White') + ' wins on time';
      stopAiClock();
      render();
    }
  }

  function startAiClock(minutes) {
    stopAiClock();
    aiClock = null;
    if (!minutes) return;
    aiClock = { w: minutes * 60000, b: minutes * 60000, lastAt: Date.now(), finished: false };
    aiClockTimer = setInterval(updateAiClocks, 250);
  }

  function subtractAiMoveTime(movedColor) {
    if (!aiClock || aiClock.finished) return;
    const now = Date.now();
    aiClock[movedColor] -= now - aiClock.lastAt;
    aiClock.lastAt = now;
    if (aiClock[movedColor] <= 0) {
      aiClock[movedColor] = 0;
      aiClock.finished = true;
      over = (movedColor === 'w' ? 'Black' : 'White') + ' wins on time';
      stopAiClock();
    }
  }

  const originalStartAI = startAI;
  startAI = function () {
    originalStartAI();
    startAiClock(Number(computerSelect.value));
  };

  const originalPlay = play;
  play = function (m, remote) {
    const movedColor = G.t === 1 ? 'w' : 'b';
    if (mode === 'ai' && aiClock && !aiClock.finished) subtractAiMoveTime(movedColor);
    originalPlay(m, remote);
  };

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

    const showClock = (mode === 'net' && multiplayerClock && multiplayerClock.baseMs > 0) || (mode === 'ai' && aiClock);
    clockBox.style.display = showClock ? 'grid' : 'none';

    if (mode === 'net' && multiplayerClock && multiplayerClock.baseMs > 0) {
      const elapsed = multiplayerClock.active ? Math.max(0, Date.now() - multiplayerClock.lastAt) : 0;
      const white = Math.max(0, multiplayerClock.w - (multiplayerClock.active === 'w' ? elapsed : 0));
      const black = Math.max(0, multiplayerClock.b - (multiplayerClock.active === 'b' ? elapsed : 0));
      $('#whiteClock').textContent = format(white);
      $('#blackClock').textContent = format(black);
      $('#whiteClock').style.color = multiplayerClock.active === 'w' ? '#ffb454' : '';
      $('#blackClock').style.color = multiplayerClock.active === 'b' ? '#ffb454' : '';
    } else if (mode === 'ai' && aiClock) {
      updateAiClocks();
    }
  };

  create.onclick = async () => {
    $('#err').textContent = '';
    try {
      const response = await fetch('/api/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes: Number(multiplayerSelect.value) })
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
    multiplayerClock = data.clock || null;
    originalOnState(data);
  };

  const originalConnect = connect;
  connect = function (code) {
    multiplayerClock = null;
    aiClock = null;
    stopAiClock();
    return originalConnect(code);
  };

  const originalLeave = leave;
  leave = function () {
    stopAiClock();
    aiClock = null;
    return originalLeave();
  };
})();
