// Phase 2 Admin Panel: Seasonal FWB/FL Opt-In Broadcasts + Staff Planning & Student/Flexi Contracts PDF
import { store, getLocalTodayDateStr } from './store.js';
import { formatMoney, escapeHtml } from './i18n.js';
import { getLegalConfig } from './legalConfig.js';
import { downloadPdfDocument } from './officeExport.js';
import { buildSeasonalAudience, getSeasonalCampaignTemplates } from './phase2Engine.js';
import { showAdminToast } from './adminState.js';
import { bindAppleDateInput } from './appleDatePicker.js';

let campaignRegion = 'all';
let campaignFormula = 'all';
let selectedTemplateId = 'fwb_rentree';

function downloadStaffContractPdf(shift) {
  const legal = getLegalConfig();
  const isFlexible = shift.contractType === 'student' || shift.contractType === 'flexi';
  const startH = Number((shift.startTime || '14:00').split(':')[0]) + Number((shift.startTime || '14:00').split(':')[1] || 0) / 60;
  const endH = Number((shift.endTime || '19:00').split(':')[0]) + Number((shift.endTime || '19:00').split(':')[1] || 0) / 60;
  const hours = Math.max(0.5, Math.round((endH - startH) * 100) / 100);
  const estPay = Math.round((hours * Number(shift.hourlyRate || 14)) * 100) / 100;

  downloadPdfDocument(`Contrat-${shift.contractType.toUpperCase()}-${shift.staffName.replace(/\s+/g, '_')}-${shift.date}.pdf`, {
    title: shift.contractType === 'flexi'
      ? 'CONTRAT DE TRAVAIL FLEXI-JOB (BELGIQUE)'
      : (shift.contractType === 'student' ? 'CONTRAT D\'OCCUPATION ÉTUDIANT (BELGIQUE)' : 'FICHE DE PRESTATION PERSONNEL (CDI)'),
    subtitle: `${legal.legalName} (${legal.vatDisplay}) · ${legal.venueAccessAddress}`,
    lines: [
      `Collaborateur : ${shift.staffName}`,
      `Fonction / Poste : ${shift.role}`,
      `Date de prestation : ${shift.date} (${shift.startTime} → ${shift.endTime} · ${hours}h)`,
      `Taux horaire brut convenu : ${formatMoney(shift.hourlyRate || 14)} / h (Brut estimé : ${formatMoney(estPay)})`,
      `Type de contrat : ${shift.contractType.toUpperCase()}`,
      isFlexible
        ? 'ATTENTION OBLIGATOIRE (Droit Social Belge) : Aucune déclaration Dimona automatique — déclarer manuellement Dimona IN (ONSS / student@work) avant l\'entrée en service.'
        : 'Contrat permanent sous régime Dimona déjà actif.',
      `Établi à Vilvoorde le ${new Date().toLocaleDateString('fr-BE')}`
    ],
    footer: `Document interne RH · ${legal.legalName} · Pas d'envoi Dimona automatique`
  });
}

export function renderPhase2AdminView() {
  const container = document.getElementById('subview-phase2');
  if (!container) return;

  const templates = getSeasonalCampaignTemplates();
  const activeTpl = templates.find(t => t.id === selectedTemplateId) || templates[0];
  const audience = buildSeasonalAudience({
    bookings: store.getAll(),
    customClients: store.getClients(),
    regionFilter: campaignRegion,
    formulaFilter: campaignFormula
  });
  const campaignLogs = store.listCampaignLogs();
  const shifts = store.listStaffShifts();

  container.innerHTML = `
    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:18px; align-items:start;">
      <!-- LEFT: Seasonal & Mass Broadcast Opt-In Campaigns -->
      <div style="padding:16px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:14px;">
        <h3 style="margin:0 0 4px 0; font-size:1rem; font-weight:800; color:var(--lm-ink);">Campagnes Saisonnières &amp; Broadcast Opt-In</h3>
        <p style="margin:0 0 12px 0; font-size:12px; color:var(--lm-ink-dim);">Envoi filtré par communauté (FWB / Vlaanderen) et formule, strictement limité aux clients ayant donné leur accord RGPD.</p>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
          <div>
            <label class="form-label" style="font-size:11px;">Campagne type (Calendrier BE)</label>
            <select id="p2-camp-template" class="form-input">
              ${templates.map(tpl => `<option value="${tpl.id}" ${tpl.id === selectedTemplateId ? 'selected' : ''}>${escapeHtml(tpl.title)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label" style="font-size:11px;">Communauté / Langue cible</label>
            <select id="p2-camp-region" class="form-input">
              <option value="all" ${campaignRegion === 'all' ? 'selected' : ''}>Toutes (FR + NL + EN)</option>
              <option value="fr" ${campaignRegion === 'fr' ? 'selected' : ''}>FWB / Francophones (FR)</option>
              <option value="nl" ${campaignRegion === 'nl' ? 'selected' : ''}>Vlaanderen / Néerlandophones (NL)</option>
            </select>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
          <div>
            <label class="form-label" style="font-size:11px;">Filtre Univers / Formule</label>
            <select id="p2-camp-formula" class="form-input">
              <option value="all" ${campaignFormula === 'all' ? 'selected' : ''}>Toutes formules</option>
              <option value="birthday" ${campaignFormula === 'birthday' ? 'selected' : ''}>Anniversaires</option>
              <option value="teambuilding" ${campaignFormula === 'teambuilding' ? 'selected' : ''}>Team Building (B2B)</option>
              <option value="school" ${campaignFormula === 'school' ? 'selected' : ''}>Écoles / Jeunesse</option>
            </select>
          </div>
          <div style="display:flex; align-items:flex-end;">
            <div style="width:100%; padding:8px 12px; border-radius:8px; background:var(--lm-ok-bg); border:1px solid var(--lm-ok-border); color:var(--lm-ok-ink); font-size:12px; font-weight:700;">
              Audience Opt-In valide : ${audience.length} contact(s)
            </div>
          </div>
        </div>

        <div style="padding:10px 12px; background:var(--lm-card); border:1px solid var(--lm-border); border-radius:10px; font-size:12px; margin-bottom:12px;">
          <div style="font-weight:700; color:var(--lm-ink);">${escapeHtml(activeTpl.subject)}</div>
          <div style="color:var(--lm-ink-muted); margin-top:3px;">${escapeHtml(activeTpl.timingHint)} · ${escapeHtml(activeTpl.preview)}</div>
        </div>

        <button type="button" class="btn btn-primary btn-sm" id="btn-p2-dispatch-campaign" ${audience.length === 0 ? 'disabled' : ''}>
          Planifier l'envoi Opt-In (${audience.length} destinataire(s))
        </button>

        <div style="margin-top:14px; border-top:1px solid var(--lm-divider); padding-top:10px;">
          <strong style="font-size:12px; color:var(--lm-ink);">Historique Broadcast (${campaignLogs.length})</strong>
          <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px; max-height:150px; overflow-y:auto;">
            ${campaignLogs.length === 0 ? '<div style="font-size:11.5px; color:var(--lm-ink-dim);">Aucune campagne enregistrée.</div>' : campaignLogs.slice(0, 8).map(c => `
              <div style="font-size:11.5px; padding:6px 8px; background:var(--lm-card); border:1px solid var(--lm-border); border-radius:8px; display:flex; justify-content:space-between; gap:8px;">
                <span><strong>${escapeHtml(c.templateId)}</strong> · ${escapeHtml(c.regionFilter.toUpperCase())} (${c.recipientCount} pax)</span>
                <span style="color:var(--lm-ink-dim);">${new Date(c.sentAt).toLocaleDateString('fr-BE')}</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <!-- RIGHT: Staff Shift Planning & Student / Flexi Contract PDF (No automatic Dimona) -->
      <div style="padding:16px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:14px;">
        <h3 style="margin:0 0 4px 0; font-size:1rem; font-weight:800; color:var(--lm-ink);">Planning Équipe &amp; Contrats Étudiants / Flexi</h3>
        <p style="margin:0 0 12px 0; font-size:12px; color:var(--lm-ink-dim);">Planification des shifts accueil/arène et génération PDF pré-remplie (rappel Dimona manuel ONSS).</p>

        <form id="p2-staff-shift-form" style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:14px;">
          <input type="text" id="p2-st-name" class="form-input" required placeholder="Nom employé / étudiant">
          <select id="p2-st-role" class="form-input">
            <option value="Animateur Arène & Briefing">Animateur Arène &amp; Briefing</option>
            <option value="Bar & Accueil">Bar &amp; Accueil</option>
            <option value="Responsable Soirée B2B">Responsable Soirée B2B</option>
          </select>
          <input type="text" readonly pattern="\\d{4}-\\d{2}-\\d{2}" id="p2-st-date" class="form-input" required value="${getLocalTodayDateStr()}">
          <div style="display:flex; gap:6px;">
            <input type="time" id="p2-st-start" class="form-input" value="13:30">
            <input type="time" id="p2-st-end" class="form-input" value="18:30">
          </div>
          <select id="p2-st-contract" class="form-input">
            <option value="student">Contrat Étudiant (Dimona manuelle)</option>
            <option value="flexi">Flexi-Job (Dimona manuelle)</option>
            <option value="cdi">Personnel Permanent / CDI</option>
          </select>
          <div style="display:flex; gap:6px;">
            <input type="number" id="p2-st-rate" class="form-input" step="0.5" min="10" value="14.5" title="Taux horaire € brut">
            <button type="submit" class="btn btn-primary btn-sm">Ajouter Shift</button>
          </div>
        </form>

        <div class="data-table-wrap">
          <table class="data-table" style="font-size:12px;">
            <thead>
              <tr>
                <th>Collaborateur</th>
                <th>Date &amp; Shift</th>
                <th>Contrat</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${shifts.length === 0 ? `
                <tr><td colspan="4" style="text-align:center; color:var(--lm-ink-dim); padding:12px;">Aucun shift planifié.</td></tr>
              ` : shifts.slice(0, 12).map(s => `
                <tr>
                  <td>
                    <strong>${escapeHtml(s.staffName)}</strong>
                    <div style="font-size:11px; color:var(--lm-ink-dim);">${escapeHtml(s.role)}</div>
                  </td>
                  <td>${escapeHtml(s.date)}<br><span style="color:var(--lm-ink-muted);">${escapeHtml(s.startTime)}–${escapeHtml(s.endTime)}</span></td>
                  <td><span class="badge" style="background:var(--lm-brand-soft); color:var(--lm-brand-ink);">${escapeHtml(s.contractType.toUpperCase())}</span></td>
                  <td>
                    <div style="display:flex; gap:4px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-st-pdf="${escapeHtml(s.id)}">Contrat PDF</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-st-del="${escapeHtml(s.id)}" style="color:var(--lm-err-ink);">Suppr.</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  bindAppleDateInput(document.getElementById('p2-st-date'), {
    getToday: getLocalTodayDateStr,
    getDayCount: (iso) => store.getBookingsByDate(iso).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired').length
  });

  document.getElementById('p2-camp-template')?.addEventListener('change', (e) => {
    selectedTemplateId = e.target.value;
    const tpl = templates.find(t => t.id === selectedTemplateId);
    if (tpl && tpl.region !== 'all') campaignRegion = tpl.region;
    renderPhase2AdminView();
  });

  document.getElementById('p2-camp-region')?.addEventListener('change', (e) => {
    campaignRegion = e.target.value;
    renderPhase2AdminView();
  });

  document.getElementById('p2-camp-formula')?.addEventListener('change', (e) => {
    campaignFormula = e.target.value;
    renderPhase2AdminView();
  });

  document.getElementById('btn-p2-dispatch-campaign')?.addEventListener('click', () => {
    if (audience.length === 0) return;
    store.recordCampaignSend({
      templateId: activeTpl.id,
      subject: activeTpl.subject,
      recipientCount: audience.length,
      regionFilter: campaignRegion,
      formulaFilter: campaignFormula
    });
    showAdminToast(`Campagne "${activeTpl.title}" enregistrée pour ${audience.length} contact(s) Opt-In.`);
    renderPhase2AdminView();
  });

  document.getElementById('p2-staff-shift-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const shift = store.saveStaffShift({
      staffName: document.getElementById('p2-st-name')?.value?.trim(),
      role: document.getElementById('p2-st-role')?.value,
      date: document.getElementById('p2-st-date')?.value,
      startTime: document.getElementById('p2-st-start')?.value || '13:30',
      endTime: document.getElementById('p2-st-end')?.value || '18:30',
      contractType: document.getElementById('p2-st-contract')?.value || 'student',
      hourlyRate: Number(document.getElementById('p2-st-rate')?.value || 14.5)
    });
    showAdminToast(`Shift ajouté pour ${shift.staffName}${shift.dimonaReminderRequired ? ' (Penser à déclarer Dimona IN manuellement)' : ''}.`);
    renderPhase2AdminView();
  });

  container.querySelectorAll('[data-st-pdf]').forEach(btn => {
    btn.onclick = () => {
      const sh = store.listStaffShifts().find(x => x.id === btn.dataset.stPdf);
      if (sh) downloadStaffContractPdf(sh);
    };
  });

  container.querySelectorAll('[data-st-del]').forEach(btn => {
    btn.onclick = () => {
      store.deleteStaffShift(btn.dataset.stDel);
      renderPhase2AdminView();
    };
  });
}

export function setupPhase2AdminTab() {
  renderPhase2AdminView();
}
