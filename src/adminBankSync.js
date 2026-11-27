// Read-Only PSD2 Bank Reconciliation UI (BNP Paribas Fortis / Ponto) — Section 5.7
import { store } from './store.js';
import { formatMoney, escapeHtml } from './i18n.js';
import { getAccessToken } from './supabaseClient.js';
import { adminCallbacks, showAdminToast } from './adminState.js';

function parseCsvBankExtract(rawText) {
  return String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map((line, i) => {
      const cols = line.includes(';') ? line.split(';') : line.split(',');
      const date = (cols[0] || new Date().toISOString().slice(0, 10)).trim();
      const amount = parseFloat(String(cols[1] || '0').replace(',', '.'));
      const counterparty = (cols[2] || '').trim();
      const remittanceInfo = cols.slice(3).join(' ').trim();
      return {
        id: `CSV-${Date.now()}-${i}`,
        date,
        amount: Number.isFinite(amount) ? amount : 0,
        counterparty,
        remittanceInfo
      };
    })
    .filter(tx => tx.amount > 0);
}

export function renderBankSyncView() {
  const container = document.getElementById('subview-banksync');
  if (!container) return;

  const reviewQueue = store.getBankReviewQueue();
  const auditLogs = store.getBankSyncLogs();
  const openBalances = store.getAll().filter(b => b.status !== 'cancelled' && !b.isCreditNote && Number(b.balanceDue || 0) > 0);

  container.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
      <div>
        <h3 style="margin:0 0 4px 0; font-size:1.05rem; font-weight:800; color:var(--lm-ink);">Synchronisation Bancaire Lecture Seule (BNP / Ponto PSD2)</h3>
        <p style="margin:0; font-size:12px; color:var(--lm-ink-dim);">Détection automatique des virements par communication structurée belge <code>+++xxx/xxxx/xxxxx+++</code> et file « À vérifier » en 1 clic.</p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-bank-demo-sample">Simuler extrait BNP / Ponto</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-bank-live-sync">Synchroniser Ponto (Lecture seule)</button>
      </div>
    </div>

    <div style="padding:12px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:12px; margin-bottom:16px;">
      <label for="bank-csv-input" class="form-label" style="font-size:12px;">Importer un extrait CSV manuel (format : Date ; Montant ; Émetteur ; Communication) :</label>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:flex-end;">
        <textarea id="bank-csv-input" class="form-input" rows="2" style="flex:1; min-width:240px; padding:8px 10px; font-family:monospace; font-size:12px;" placeholder="2026-11-27;360.00;DELHAIZE NV;+++090/9337/55493+++ Acompte TB"></textarea>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-bank-import-csv">Analyser &amp; Rapprocher</button>
      </div>
    </div>

    <h4 style="margin:0 0 8px 0; font-size:13px; font-weight:700; color:var(--lm-ink);">
      File « À vérifier » (${reviewQueue.length} virement(s) à confirmer en 1 clic)
    </h4>
    <div class="data-table-wrap" style="margin-bottom:20px;">
      <table class="data-table" style="font-size:12.5px;">
        <thead>
          <tr>
            <th>Date</th>
            <th>Émetteur</th>
            <th>Montant</th>
            <th>Communication / Motif</th>
            <th>Dossier suggéré</th>
            <th>Validation 1 clic</th>
          </tr>
        </thead>
        <tbody>
          ${reviewQueue.length === 0 ? `
            <tr><td colspan="6" style="text-align:center; color:var(--lm-ink-dim); padding:16px;">Aucun virement en attente dans la file « À vérifier ».</td></tr>
          ` : reviewQueue.map(item => `
            <tr>
              <td>${escapeHtml(item.date || '-')}</td>
              <td><strong>${escapeHtml(item.counterparty || 'Virement')}</strong></td>
              <td><strong style="color:var(--lm-brand-ink);">${formatMoney(item.amount)}</strong></td>
              <td style="font-size:11.5px; color:var(--lm-ink-muted);">${escapeHtml(item.remittanceInfo || '-')}</td>
              <td>
                <select class="form-input bank-match-select" data-tx-id="${escapeHtml(item.txId)}" style="height:30px; font-size:12px;">
                  ${openBalances.map(bk => `<option value="${escapeHtml(bk.id)}" ${bk.id === item.suggestedBookingId ? 'selected' : ''}>#${escapeHtml(bk.id)} · ${escapeHtml(bk.companyName || bk.customerName)} (${formatMoney(bk.balanceDue)} dû)</option>`).join('')}
                </select>
              </td>
              <td>
                <button type="button" class="btn btn-primary btn-sm" data-bank-approve="${escapeHtml(item.txId)}">Approuver &amp; Créditer</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <h4 style="margin:0 0 8px 0; font-size:13px; font-weight:700; color:var(--lm-ink);">
      Journal des rapprochements bancaires (${auditLogs.length})
    </h4>
    <div class="data-table-wrap">
      <table class="data-table" style="font-size:12px;">
        <thead>
          <tr>
            <th>Horodatage</th>
            <th>Transaction</th>
            <th>Dossier crédité</th>
            <th>Montant</th>
            <th>Mode</th>
          </tr>
        </thead>
        <tbody>
          ${auditLogs.length === 0 ? `
            <tr><td colspan="5" style="text-align:center; color:var(--lm-ink-dim); padding:14px;">Aucun rapprochement enregistré pour le moment.</td></tr>
          ` : auditLogs.slice(0, 20).map(l => `
            <tr>
              <td>${new Date(l.timestamp).toLocaleString('fr-BE')}</td>
              <td style="font-family:monospace;">${escapeHtml(l.txId)}</td>
              <td><strong>#${escapeHtml(l.bookingId)}</strong></td>
              <td style="color:var(--lm-ok-ink); font-weight:700;">+${formatMoney(l.amount)}</td>
              <td><span class="badge" style="background:var(--lm-ok-bg); color:var(--lm-ok-ink);">${escapeHtml(l.reason)}</span></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('btn-bank-import-csv')?.addEventListener('click', () => {
    const raw = document.getElementById('bank-csv-input')?.value || '';
    const txs = parseCsvBankExtract(raw);
    if (txs.length === 0) {
      showAdminToast('Aucune ligne valide détectée dans l\'extrait.', 'error');
      return;
    }
    const res = store.applyBankReconciliationMatches(txs);
    showAdminToast(`${res.matched.length} virement(s) rapproché(s) auto · ${res.needsReview.length} à vérifier.`);
    renderBankSyncView();
    adminCallbacks.renderAllViews?.();
  });

  document.getElementById('btn-bank-demo-sample')?.addEventListener('click', () => {
    const firstOpen = openBalances[0];
    const sampleTxs = firstOpen ? [
      {
        id: `BNP-DEMO-${Date.now()}`,
        date: new Date().toISOString().slice(0, 10),
        amount: firstOpen.balanceDue,
        counterparty: (firstOpen.companyName || firstOpen.customerName || 'CLIENT').toUpperCase(),
        remittanceInfo: `Virement BNP ${firstOpen.structuredComm || ''}`
      }
    ] : [
      { id: `BNP-DEMO-${Date.now()}`, date: new Date().toISOString().slice(0, 10), amount: 240, counterparty: 'SOGETI BELGIUM', remittanceInfo: 'Acompte Laser' }
    ];
    const res = store.applyBankReconciliationMatches(sampleTxs);
    showAdminToast(`Extrait BNP test traité : ${res.matched.length} auto-lettré(s), ${res.needsReview.length} à vérifier.`);
    renderBankSyncView();
    adminCallbacks.renderAllViews?.();
  });

  document.getElementById('btn-bank-live-sync')?.addEventListener('click', async () => {
    try {
      const jwt = await getAccessToken();
      const res = await fetch('/.netlify/functions/bank-sync', {
        method: 'GET',
        headers: jwt ? { Authorization: `Bearer ${jwt}` } : {}
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) {
        showAdminToast(data?.error || 'Erreur synchronisation Ponto', 'error');
        return;
      }
      if (!data.configured) {
        showAdminToast(data.message || 'Ponto non configuré (mode lecture seule prêt).');
        return;
      }
      const rec = store.applyBankReconciliationMatches(data.transactions || []);
      showAdminToast(`Sync Ponto OK : ${rec.matched.length} crédités · ${rec.needsReview.length} à vérifier.`);
      renderBankSyncView();
      adminCallbacks.renderAllViews?.();
    } catch {
      showAdminToast('Impossible de joindre /.netlify/functions/bank-sync', 'error');
    }
  });

  container.querySelectorAll('[data-bank-approve]').forEach(btn => {
    btn.onclick = () => {
      const txId = btn.dataset.bankApprove;
      const sel = container.querySelector(`.bank-match-select[data-tx-id="${txId}"]`);
      const bookingId = sel ? sel.value : null;
      const ok = store.approveBankReviewMatch(txId, bookingId);
      if (ok) {
        showAdminToast(`Virement ${txId} approuvé et crédité sur #${bookingId}.`);
        renderBankSyncView();
        adminCallbacks.renderAllViews?.();
      }
    };
  });
}

export function setupBankSyncTab() {
  renderBankSyncView();
}
