// ==UserScript==
// @name         PR.social Instagram Auto Follow & Like Bot (Official API)
// @namespace    https://pr.social/
// @version      1.1.0
// @description  Official Worker API v1 automation for Instagram Likes & Follows. Auto-links account, handles rate limits, and executes tasks safely.
// @author       PR Market Developer
// @match        *://www.instagram.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @connect      api.pr.social
// ==/UserScript==

(function () {
    'use strict';

    const BASE_URL = 'https://api.pr.social/api/v1';

    // ==========================================
    // 1. STATE & SAVED SETTINGS
    // ==========================================
    let state = {
        running: GM_getValue('pr_running', false),
        token: GM_getValue('pr_token', ''),
        username: GM_getValue('pr_username', ''),
        doFollow: GM_getValue('pr_do_follow', true),
        doLike: GM_getValue('pr_do_like', true),
        extraDelay: GM_getValue('pr_extra_delay', 10),
        completed: GM_getValue('pr_completed', 0),
        services: [] // Cached Instagram services from /services
    };

    // ==========================================
    // 2. FLOATING CONTROL PANEL UI
    // ==========================================
    function buildUI() {
        if (document.getElementById('pr-bot-panel')) return;

        const panel = document.createElement('div');
        panel.id = 'pr-bot-panel';
        panel.style.cssText = `
            position: fixed; bottom: 18px; right: 18px; width: 320px;
            background: #111317; color: #f1f5f9; border: 1px solid #2a2f3a;
            border-radius: 12px; padding: 14px; z-index: 999999;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            box-shadow: 0 10px 30px rgba(0,0,0,0.65); font-size: 12.5px;
        `;

        panel.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #222630; padding-bottom:8px; margin-bottom:10px;">
                <strong style="font-size:13.5px; color:#fff;">⚡ PR.social IG Worker</strong>
                <span id="pr-badge" style="padding:2px 8px; border-radius:99px; font-size:10.5px; font-weight:600; background:${state.running ? '#15803d' : '#334155'}; color:#fff;">
                    ${state.running ? 'ACTIVE' : 'IDLE'}
                </span>
            </div>

            <div style="margin-bottom:8px;">
                <label style="display:block; color:#94a3b8; margin-bottom:3px;">API Token (starts with prsa_):</label>
                <input type="password" id="pr-token" value="${state.token}" placeholder="prsa_xxxxxxxxxxxx"
                    style="width:100%; box-sizing:border-box; padding:6px 8px; border-radius:6px; border:1px solid #2e3440; background:#1a1d24; color:#fff; outline:none;">
            </div>

            <div style="margin-bottom:8px;">
                <label style="display:block; color:#94a3b8; margin-bottom:3px;">Instagram Username (without @):</label>
                <input type="text" id="pr-user" value="${state.username}" placeholder="your_ig_username"
                    style="width:100%; box-sizing:border-box; padding:6px 8px; border-radius:6px; border:1px solid #2e3440; background:#1a1d24; color:#fff; outline:none;">
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; background:#181b22; padding:6px 8px; border-radius:6px; border:1px solid #252a34;">
                <label style="cursor:pointer; display:flex; align-items:center; gap:4px;">
                    <input type="checkbox" id="pr-chk-follow" ${state.doFollow ? 'checked' : ''}> Follow
                </label>
                <label style="cursor:pointer; display:flex; align-items:center; gap:4px;">
                    <input type="checkbox" id="pr-chk-like" ${state.doLike ? 'checked' : ''}> Like
                </label>
                <div style="display:flex; align-items:center; gap:4px;">
                    <span style="color:#94a3b8;">+Delay(s):</span>
                    <input type="number" id="pr-delay" value="${state.extraDelay}" min="3" max="120"
                        style="width:44px; padding:2px 4px; border-radius:4px; border:1px solid #2e3440; background:#111317; color:#fff; text-align:center;">
                </div>
            </div>

            <button id="pr-start-btn" style="width:100%; padding:8px; border:none; border-radius:6px; font-weight:600; cursor:pointer; background:${state.running ? '#dc2626' : '#2563eb'}; color:#fff; margin-bottom:10px;">
                ${state.running ? '⏹ Stop Automation' : '▶ Start Automation'}
            </button>

            <div style="background:#0c0e12; padding:8px; border-radius:6px; border:1px solid #1f242d;">
                <div style="display:flex; justify-content:space-between; font-size:11px; color:#64748b; margin-bottom:4px;">
                    <span>Activity Log</span>
                    <span>Settled: <strong id="pr-count" style="color:#22c55e;">${state.completed}</strong></span>
                </div>
                <div id="pr-logs" style="height:75px; overflow-y:auto; font-size:11px; color:#cbd5e1; line-height:1.45;">
                    Ready. Enter token & username to start.
                </div>
            </div>
        `;

        document.body.appendChild(panel);
        document.getElementById('pr-start-btn').addEventListener('click', toggleWorker);
    }

    function addLog(text, color = '#cbd5e1') {
        const box = document.getElementById('pr-logs');
        if (!box) return;
        const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        box.innerHTML = `<div style="color:${color}">[${t}] ${text}</div>` + box.innerHTML;
    }

    // ==========================================
    // 3. OFFICIAL PR.SOCIAL API CLIENT
    // ==========================================
    function callApi(method, path, queryParams = {}, bodyObj = null) {
        return new Promise((resolve, reject) => {
            const url = new URL(BASE_URL + path);
            if (path !== '/health') {
                url.searchParams.set('api_token', state.token);
            }
            for (const [k, v] of Object.entries(queryParams)) {
                url.searchParams.set(k, v);
            }

            GM_xmlhttpRequest({
                method: method,
                url: url.toString(),
                headers: bodyObj ? { 'Content-Type': 'application/json' } : {},
                data: bodyObj ? JSON.stringify(bodyObj) : null,
                onload: (res) => {
                    if (res.status === 429) {
                        const retry = parseInt(res.responseHeaders.match(/retry-after:\s*(\d+)/i)?.[1] || '60', 10);
                        resolve({ error: 'flood', retry_after: retry });
                        return;
                    }
                    if (res.status >= 500) {
                        resolve({ error: 'server_error', retry_after: 30 });
                        return;
                    }
                    try {
                        resolve(JSON.parse(res.responseText));
                    } catch (e) {
                        reject('Invalid JSON from server');
                    }
                },
                onerror: () => reject('Network connection failed')
            });
        });
    }

    // ==========================================
    // 4. START / STOP & INITIAL SETUP
    // ==========================================
    async function toggleWorker() {
        if (state.running) {
            setRunningState(false);
            sessionStorage.removeItem('pr_active_order');
            addLog('Stopped by user.', '#f87171');
            return;
        }

        const token = document.getElementById('pr-token').value.trim();
        const username = document.getElementById('pr-user').value.trim().replace(/^@/, '');
        const doFollow = document.getElementById('pr-chk-follow').checked;
        const doLike = document.getElementById('pr-chk-like').checked;
        const extraDelay = Math.max(3, parseInt(document.getElementById('pr-delay').value, 10) || 10);

        if (!token.startsWith('prsa_')) {
            alert('Please enter a valid PR.social API token starting with "prsa_"');
            return;
        }
        if (!username) {
            alert('Please enter your Instagram username!');
            return;
        }
        if (!doFollow && !doLike) {
            alert('Select at least one task type (Follow or Like).');
            return;
        }

        state.token = token;
        state.username = username;
        state.doFollow = doFollow;
        state.doLike = doLike;
        state.extraDelay = extraDelay;

        GM_setValue('pr_token', token);
        GM_setValue('pr_username', username);
        GM_setValue('pr_do_follow', doFollow);
        GM_setValue('pr_do_like', doLike);
        GM_setValue('pr_extra_delay', extraDelay);

        setRunningState(true);
        addLog('Linking account & loading services...', '#60a5fa');

        // Step A: Link account via POST /accounts/add
        const linkRes = await callApi('POST', '/accounts/add', {}, {
            platform: 'instagram',
            usernames: [state.username]
        });

        if (linkRes.error && !['account_check_pending'].includes(linkRes.error)) {
            addLog(`Account link error: ${linkRes.error}`, '#f87171');
            if (['api_token_invalid', 'api_key_blocked', 'api_key_not_active'].includes(linkRes.error)) {
                setRunningState(false);
                return;
            }
        } else {
            addLog(`Account @${state.username} ready.`, '#4ade80');
        }

        workerLoop();
    }

    function setRunningState(isRun) {
        state.running = isRun;
        GM_setValue('pr_running', isRun);
        const btn = document.getElementById('pr-start-btn');
        const badge = document.getElementById('pr-badge');
        if (btn && badge) {
            btn.textContent = isRun ? '⏹ Stop Automation' : '▶ Start Automation';
            btn.style.background = isRun ? '#dc2626' : '#2563eb';
            badge.textContent = isRun ? 'ACTIVE' : 'IDLE';
            badge.style.background = isRun ? '#15803d' : '#334155';
        }
    }

    // ==========================================
    // 5. SERVICE DISCOVERY & IG DOM ACTIONS
    // ==========================================
    async function loadInstagramServices() {
        const res = await callApi('GET', '/services');
        if (res.error) return res;

        const list = Array.isArray(res) ? res : (res.services || []);
        state.services = list.filter(s => {
            const p = (s.platform || s.network || '').toLowerCase();
            const t = (s.type || s.name || s.action || '').toLowerCase();
            if (!p.includes('instagram')) return false;
            if (state.doFollow && t.includes('follow')) return true;
            if (state.doLike && t.includes('like')) return true;
            return false;
        });
        return { ok: true };
    }

    async function executeIgDomAction(actionType) {
        await new Promise(r => setTimeout(r, 4500)); // Wait for Instagram React UI render

        // Detect broken/unavailable page
        const pageText = document.body.innerText || '';
        if (pageText.includes("Sorry, this page isn't available") || pageText.includes("Page Not Found")) {
            return 'dead_link';
        }

        if (actionType === 'follow') {
            const btns = Array.from(document.querySelectorAll('button'));
            const alreadyFollowing = btns.find(b => ['following', 'requested'].includes(b.textContent.trim().toLowerCase()));
            if (alreadyFollowing) return 'done';

            const followBtn = btns.find(b => b.textContent.trim().toLowerCase() === 'follow');
            if (followBtn) {
                followBtn.click();
                await new Promise(r => setTimeout(r, 1500));
                return 'done';
            }
        } else if (actionType === 'like') {
            const unlikeSvg = document.querySelector('svg[aria-label="Unlike"]');
            if (unlikeSvg) return 'done';

            const likeSvg = document.querySelector('svg[aria-label="Like"]');
            if (likeSvg) {
                const target = likeSvg.closest('div[role="button"]') || likeSvg.closest('button') || likeSvg.parentElement;
                if (target) {
                    target.click();
                    await new Promise(r => setTimeout(r, 1500));
                    return 'done';
                }
            }
        }
        return 'not_found';
    }

    // ==========================================
    // 6. MAIN SINGLE-MODE WORKER LOOP
    // ==========================================
    async function workerLoop() {
        if (!state.running) return;

        // PART 1: If we navigated to a target URL, execute & confirm
        const activeOrder = JSON.parse(sessionStorage.getItem('pr_active_order') || 'null');
        if (activeOrder) {
            addLog(`Performing ${activeOrder.action.toUpperCase()} on order #${activeOrder.order_id}...`);
            const outcome = await executeIgDomAction(activeOrder.action);

            if (outcome === 'done') {
                addLog('Verifying with /check...');
                const checkRes = await callApi('GET', '/check', {
                    order_id: activeOrder.order_id,
                    account_identity: state.username
                });

                if (!checkRes.error) {
                    state.completed++;
                    GM_setValue('pr_completed', state.completed);
                    const cEl = document.getElementById('pr-count');
                    if (cEl) cEl.textContent = state.completed;
                    addLog(`Paid! Order #${activeOrder.order_id} settled.`, '#4ade80');
                } else {
                    addLog(`Check notice: ${checkRes.error}`, '#fbbf24');
                }
            } else if (outcome === 'dead_link') {
                addLog('Broken link detected. Calling /cancel...', '#f87171');
                await callApi('GET', '/cancel', {
                    order_id: activeOrder.order_id,
                    account_identity: state.username
                });
            } else {
                addLog('Action button unavailable. Calling /ignore...', '#fbbf24');
                await callApi('GET', '/ignore', {
                    order_id: activeOrder.order_id,
                    account_identity: state.username
                });
            }

            sessionStorage.removeItem('pr_active_order');

            // Respect service delay + user extra safety delay
            const totalWait = (activeOrder.delay || 10) + state.extraDelay + Math.floor(Math.random() * 6);
            addLog(`Cooldown ${totalWait}s before next task...`, '#94a3b8');
            setTimeout(() => {
                window.location.href = 'https://www.instagram.com/';
            }, totalWait * 1000);
            return;
        }

        // PART 2: Fetch available Instagram services if empty
        if (state.services.length === 0) {
            const srvStatus = await loadInstagramServices();
            if (srvStatus.error) {
                const wait = srvStatus.retry_after || 60;
                addLog(`Service fetch (${srvStatus.error}). Waiting ${wait}s...`, '#fbbf24');
                setTimeout(workerLoop, wait * 1000);
                return;
            }
            if (state.services.length === 0) {
                addLog('No active IG Follow/Like services found. Retrying in 60s...', '#fbbf24');
                setTimeout(workerLoop, 60000);
                return;
            }
        }

        // PART 3: Pick a service and request an order via GET /getOrder
        const chosenService = state.services[Math.floor(Math.random() * state.services.length)];
        const sName = (chosenService.type || chosenService.name || '').toLowerCase();
        const actionType = sName.includes('follow') ? 'follow' : 'like';

        addLog(`Pulling order (Service #${chosenService.id || chosenService.service_id})...`);
        const orderRes = await callApi('GET', '/getOrder', {
            service_id: chosenService.id || chosenService.service_id,
            account_identity: state.username
        });

        if (orderRes.error) {
            const wait = orderRes.retry_after || 60;
            addLog(`Queue status: ${orderRes.error}. Waiting ${wait}s...`, '#fbbf24');

            // Stop permanently on fatal key/account errors
            if (['api_token_invalid', 'api_key_blocked', 'account_check_failed'].includes(orderRes.error)) {
                setRunningState(false);
                addLog('Stopped due to account/token error.', '#f87171');
                return;
            }
            setTimeout(workerLoop, wait * 1000);
            return;
        }

        if (orderRes.order_id && orderRes.url) {
            sessionStorage.setItem('pr_active_order', JSON.stringify({
                order_id: orderRes.order_id,
                url: orderRes.url,
                action: actionType,
                delay: chosenService.delay || 10
            }));
            addLog(`Order #${orderRes.order_id} received! Opening...`, '#60a5fa');
            window.location.href = orderRes.url;
        } else {
            addLog('Unexpected response. Retrying in 30s...', '#fbbf24');
            setTimeout(workerLoop, 30000);
        }
    }

    // Boot
    window.addEventListener('load', () => {
        buildUI();
        if (state.running && state.token && state.username) {
            setTimeout(workerLoop, 2000);
        }
    });
})();
      
