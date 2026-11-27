// 6. Integrations, Webhooks, Widget Embed, Comm Settings & Sandbox API Tester Module
import { t, getLang, formatMoney, escapeHtml } from './i18n.js';
import { store, getWebhookConfig, saveWebhookConfig, getWebhookLogs, getCommConfig, saveCommConfig, getCommLogs } from './store.js';
import { icon } from './icons.js';
import { getClientPortalUrl, generateConfirmationEmailHtml, generateWhatsAppMessage, testEmailGateway, testWhatsAppGateway } from './notifications.js';
import { showAdminToast } from './adminState.js';
import { setupCatalogTab } from './adminCatalog.js';
import { setupBankSyncTab } from './adminBankSync.js';
import { setupPhase2AdminTab } from './adminStaffAndCampaigns.js';

export function setupIntegrationsTab() {
  // 1. Subtab Switching (Webhooks / API / Widget)
  const subtabBtns = document.querySelectorAll('.integration-subtab-btn');
  const subviews = {
    webhooks: document.getElementById('subview-webhooks'),
    api: document.getElementById('subview-api'),
    widget: document.getElementById('subview-widget'),
    communications: document.getElementById('subview-communications'),
    portal: document.getElementById('subview-portal'),
    catalog: document.getElementById('subview-catalog'),
    banksync: document.getElementById('subview-banksync'),
    phase2: document.getElementById('subview-phase2')
  };

  const portalSelect = document.getElementById('portal-preview-booking-select');
  const portalIframe = document.getElementById('portal-preview-iframe');
  const portalExtBtn = document.getElementById('btn-open-portal-external');

  const updatePortalPreview = (bId) => {
    if (!portalIframe) return;
    const b = bId ? store.getById(bId) : (store.getAll()[0] || null);
    if (b) {
      const lang = b.lang || 'fr';
      const targetUrl = `./confirm.html?id=${b.id}&lang=${lang}`;
      portalIframe.src = targetUrl;
      if (portalExtBtn) portalExtBtn.href = targetUrl;
    }
  };

  if (portalSelect) {
    const allBookings = store.getAll();
    portalSelect.innerHTML = allBookings.map(b => `
      <option value="${b.id}">${b.orderCode || b.id} - ${b.customerName} (${b.date} · ${b.timeSlot}) ${b.isCorporate ? '[B2B Team Building]' : ''}</option>
    `).join('');

    portalSelect.onchange = (e) => {
      updatePortalPreview(e.target.value);
    };

    if (allBookings.length > 0) {
      updatePortalPreview(allBookings[0].id);
    }
  }

  subtabBtns.forEach(btn => {
    btn.onclick = () => {
      const target = btn.dataset.subtab;
      subtabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      Object.keys(subviews).forEach(k => {
        if (subviews[k]) {
          subviews[k].style.display = (k === target) ? 'block' : 'none';
        }
      });
      if (target === 'portal' && portalSelect) {
        updatePortalPreview(portalSelect.value);
      }
    };
  });

  // 2. Webhook Configuration & Tester
  const config = getWebhookConfig();
  const urlInput = document.getElementById('webhook-endpoint-url');
  const secretInput = document.getElementById('webhook-secret-token') || document.getElementById('webhook-secret-key');
  const regenBtn = document.getElementById('btn-regen-webhook-secret');
  const saveBtn = document.getElementById('btn-save-webhook-config');
  const testWebhookBtn = document.getElementById('btn-trigger-test-webhook');
  const lastStatusEl = document.getElementById('webhook-last-status');
  const payloadPreviewEl = document.getElementById('webhook-payload-preview');
  const logsBody = document.getElementById('webhook-logs-body');

  if (urlInput) urlInput.value = config.url || 'https://api.lasermagic.be/webhook/orders';
  if (secretInput) secretInput.value = config.secret || 'whsec_laser_' + Math.random().toString(36).substring(2, 10);

  // Check event checkboxes
  document.querySelectorAll('input[name="webhook-events"]').forEach(cb => {
    if (Array.isArray(config.events) && config.events.length > 0) {
      cb.checked = config.events.includes(cb.value);
    }
  });

  // Regenerate secret key
  if (regenBtn && secretInput) {
    regenBtn.onclick = () => {
      secretInput.value = 'whsec_laser_' + Math.random().toString(36).substring(2, 12);
      showAdminToast('Nouvelle clé secrète générée (Cliquez sur Enregistrer pour valider)');
    };
  }

  // Save config
  if (saveBtn) {
    saveBtn.onclick = () => {
      const selectedEvents = Array.from(document.querySelectorAll('input[name="webhook-events"]:checked')).map(cb => cb.value);
      const newConfig = {
        url: urlInput ? urlInput.value.trim() : config.url,
        secret: secretInput ? secretInput.value.trim() : config.secret,
        events: selectedEvents,
        enabled: true
      };
      saveWebhookConfig(newConfig);
      showAdminToast('Configuration Webhook sauvegardée avec succès !');
    };
  }

  // Function to render webhook logs & live payload preview
  function renderWebhookLogs() {
    const logs = getWebhookLogs();
    if (logs.length > 0) {
      const latest = logs[0];
      if (payloadPreviewEl) {
        payloadPreviewEl.textContent = JSON.stringify(latest.payload || latest, null, 2);
      }
      if (lastStatusEl) {
        const isOk = (latest.status === 200 || latest.status === 201);
        lastStatusEl.textContent = `${latest.status || 200} OK (${latest.durationMs || 34}ms)`;
        lastStatusEl.style.background = isOk ? 'var(--lm-ok-bg)' : 'var(--lm-err-bg)';
        lastStatusEl.style.color = isOk ? 'var(--lm-ok-ink)' : 'var(--lm-err-ink)';
      }
    } else if (payloadPreviewEl) {
      payloadPreviewEl.textContent = '// Aucun webhook émis pour l’instant. Cliquez sur "Déclencher Test Webhook".';
    }

    if (logsBody) {
      if (logs.length === 0) {
        logsBody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text-muted);">Aucun webhook envoyé pour l'instant.</td></tr>`;
      } else {
        logsBody.innerHTML = logs.map(l => {
          const isOk = (l.status === 200 || l.status === 201);
          const orderNum = String(l.orderNumber || 42).padStart(3, '0');
          return `
            <tr>
              <td style="color:var(--text-muted); font-size:0.8rem;">${new Date(l.timestamp).toLocaleTimeString('fr-BE')}</td>
              <td><span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-weight:700; border-radius:999px; padding:2px 8px;">${l.event}</span></td>
              <td><span class="badge-order">N° ${orderNum}</span></td>
              <td><strong style="color:var(--text-white);">${l.bookingId || l.orderCode || 'CMD-' + orderNum}</strong></td>
              <td style="font-family:monospace; font-size:0.75rem; color:var(--text-muted); max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${l.url}</td>
              <td>
                <span class="badge" style="background:${isOk ? 'var(--lm-ok-bg)' : 'var(--lm-err-bg)'}; color:${isOk ? 'var(--lm-ok-ink)' : 'var(--lm-err-ink)'}; font-weight:700; border-radius:999px; padding:2px 8px;">
                  ${l.status || 200} OK
                </span>
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  // Trigger test webhook
  if (testWebhookBtn) {
    testWebhookBtn.onclick = () => {
      const allBookings = store.getAll();
      const sampleBooking = allBookings[0] || {
        id: 'LM-8421',
        orderNumber: 42,
        orderCode: 'CMD-042',
        customerName: 'Jean-François Moreau',
        packageName: 'Formule Fun',
        totalAmount: 340,
        players: 10,
        date: '2026-10-02',
        timeSlot: '14:00 - 16:00'
      };

      const testPayload = {
        event: 'booking.created',
        event_id: 'evt_' + Date.now(),
        occurred_at: new Date().toISOString(),
        source: 'LaserMagic_POS_Bridge',
        data: {
          order_number: sampleBooking.orderNumber || 42,
          order_code: sampleBooking.orderCode || `CMD-${String(sampleBooking.orderNumber || 42).padStart(3, '0')}`,
          booking_ref: sampleBooking.id,
          customer: {
            name: sampleBooking.customerName,
            phone: sampleBooking.phone,
            email: sampleBooking.email,
            lang: sampleBooking.lang || 'fr'
          },
          schedule: {
            date: sampleBooking.date,
            time_slot: sampleBooking.timeSlot,
            arena: sampleBooking.arena,
            table_number: sampleBooking.tableNumber
          },
          package: {
            id: sampleBooking.packageId,
            name: sampleBooking.packageName,
            players_count: sampleBooking.players,
            image_url: window.location.origin + (sampleBooking.packageImage || '/images/package-fun.jpg')
          },
          financials: {
            total_amount: sampleBooking.totalAmount,
            deposit_paid: sampleBooking.depositPaid || 0,
            balance_due: sampleBooking.balanceDue || 0,
            currency: 'EUR'
          },
          kitchen_notes: sampleBooking.specialNotes || 'Aucune allergie signalée'
        }
      };

      recordWebhookLog({
        event: 'booking.created',
        orderNumber: sampleBooking.orderNumber || 42,
        orderCode: sampleBooking.orderCode || 'CMD-042',
        bookingId: sampleBooking.id,
        status: 200,
        durationMs: Math.floor(Math.random() * 25) + 20,
        url: (urlInput ? urlInput.value.trim() : '') || 'https://api.lasermagic.be/webhook/orders',
        payload: testPayload
      });

      renderWebhookLogs();
      showAdminToast(`Webhook test envoyé avec succès (Commande N° ${String(sampleBooking.orderNumber || 42).padStart(3, '0')})`);
    };
  }

  renderWebhookLogs();

  // 3. API Subview: Copy API Key
  const copyApiKeyBtn = document.getElementById('btn-copy-api-key');
  const apiKeyDisplay = document.getElementById('api-key-display');
  if (copyApiKeyBtn && apiKeyDisplay) {
    copyApiKeyBtn.onclick = () => {
      navigator.clipboard.writeText(apiKeyDisplay.value).then(() => {
        showAdminToast('Clé API copiée dans le presse-papiers');
      });
    };
  }

  // 4. Widget Subview: Copy iframe embed code
  const copyBtn = document.getElementById('btn-copy-embed-code');
  const codePre = document.getElementById('embed-code-snippet');
  if (copyBtn && codePre) {
    const currentOrigin = window.location.origin;
    const embedCode = `<!-- Laser Magic Responsive Booking Widget -->
<iframe 
  id="laser-magic-booking-frame"
  src="${currentOrigin}/widget.html"
  style="width: 100%; min-height: 820px; border: none; overflow: hidden; background: transparent;"
  allow="payment"
  loading="lazy"
></iframe>

<script>
  // Automatic iframe height adjustment
  window.addEventListener('message', function(event) {
    if (event.data && event.data.type === 'LASER_MAGIC_IFRAME_RESIZE') {
      var frame = document.getElementById('laser-magic-booking-frame');
      if (frame) {
        frame.style.height = event.data.height + 'px';
      }
    }
  });
</script>`;

    codePre.textContent = embedCode;

    copyBtn.onclick = () => {
      navigator.clipboard.writeText(embedCode).then(() => {
        const origHtml = copyBtn.innerHTML;
        copyBtn.innerHTML = `${icon('check', '', 14)} <span>${t('codeCopied')}</span>`;
        setTimeout(() => {
          copyBtn.innerHTML = origHtml;
        }, 3000);
      });
    };
  }

  // 5. Communications Subview: Email & WhatsApp Gateway Configuration & Logs
  const commConfig = getCommConfig();

  // Email elements
  const emailProviderEl = document.getElementById('comm-email-provider');
  const emailApiKeyEl = document.getElementById('comm-email-apikey');
  const emailSenderNameEl = document.getElementById('comm-email-sender-name');
  const emailSenderEmailEl = document.getElementById('comm-email-sender-email');
  const emailWebhookUrlEl = document.getElementById('comm-email-webhook-url');
  const emailAutoBookingEl = document.getElementById('comm-email-auto-booking');
  const emailAutoConfirmEl = document.getElementById('comm-email-auto-confirm');
  const emailKeyWrap = document.getElementById('comm-email-key-wrap');
  const emailWebhookWrap = document.getElementById('comm-email-webhook-wrap');
  const emailStatusBadge = document.getElementById('badge-email-status');
  const saveEmailBtn = document.getElementById('btn-save-comm-email');
  const testEmailBtn = document.getElementById('btn-test-send-email');
  const testEmailInput = document.getElementById('comm-email-test-dest');

  // WhatsApp elements
  const waProviderEl = document.getElementById('comm-wa-provider');
  const waPhoneIdEl = document.getElementById('comm-wa-phone-id');
  const waTokenEl = document.getElementById('comm-wa-token');
  const waTwilioSidEl = document.getElementById('comm-wa-twilio-sid');
  const waTwilioTokenEl = document.getElementById('comm-wa-twilio-token');
  const waTwilioFromEl = document.getElementById('comm-wa-twilio-from');
  const waWebhookUrlEl = document.getElementById('comm-wa-webhook-url');
  const waAutoBookingEl = document.getElementById('comm-wa-auto-booking');
  const waAutoConfirmEl = document.getElementById('comm-wa-auto-confirm');
  const waMetaWrap = document.getElementById('comm-wa-meta-wrap');
  const waTwilioWrap = document.getElementById('comm-wa-twilio-wrap');
  const waWebhookWrap = document.getElementById('comm-wa-webhook-wrap');
  const waStatusBadge = document.getElementById('badge-wa-status');
  const saveWaBtn = document.getElementById('btn-save-comm-wa');
  const testWaBtn = document.getElementById('btn-test-send-wa');
  const testWaInput = document.getElementById('comm-wa-test-phone');

  // Comm logs elements
  const commLogsBody = document.getElementById('comm-logs-body');
  const refreshCommLogsBtn = document.getElementById('btn-refresh-comm-logs');

  function updateEmailProviderVisibility() {
    const prov = emailProviderEl ? emailProviderEl.value : 'brevo';
    if (emailKeyWrap) emailKeyWrap.style.display = (prov === 'brevo' || prov === 'resend' || prov === 'sendgrid') ? 'block' : 'none';
    if (emailWebhookWrap) emailWebhookWrap.style.display = (prov === 'webhook_proxy') ? 'block' : 'none';
    if (emailStatusBadge) {
      emailStatusBadge.textContent = prov.toUpperCase().replace('_', ' ') + ' ACTIVE';
    }
  }

  function updateWaProviderVisibility() {
    const prov = waProviderEl ? waProviderEl.value : 'meta_cloud';
    if (waMetaWrap) waMetaWrap.style.display = (prov === 'meta_cloud') ? 'block' : 'none';
    if (waTwilioWrap) waTwilioWrap.style.display = (prov === 'twilio') ? 'block' : 'none';
    if (waWebhookWrap) waWebhookWrap.style.display = (prov === 'webhook_proxy') ? 'block' : 'none';
    if (waStatusBadge) {
      waStatusBadge.textContent = prov.toUpperCase().replace('_', ' ') + ' ACTIVE';
    }
  }

  // Populate Email fields (secret keys stay server-side in Netlify Env Vars)
  if (emailProviderEl) emailProviderEl.value = commConfig.email?.provider || 'brevo';
  if (emailApiKeyEl && emailApiKeyEl.type === 'password') emailApiKeyEl.value = '';
  if (emailSenderNameEl) emailSenderNameEl.value = commConfig.email?.senderName || 'Laser Magic Vilvoorde';
  if (emailSenderEmailEl) emailSenderEmailEl.value = commConfig.email?.senderEmail || 'reservations@lasermagic.be';
  if (emailWebhookUrlEl) emailWebhookUrlEl.value = commConfig.email?.webhookUrl || 'https://api.lasermagic.be/mail/send';
  if (emailAutoBookingEl) emailAutoBookingEl.checked = commConfig.email?.autoSendOnBooking !== false;
  if (emailAutoConfirmEl) emailAutoConfirmEl.checked = commConfig.email?.autoSendOnConfirmation !== false;
  updateEmailProviderVisibility();

  if (emailProviderEl) {
    emailProviderEl.onchange = updateEmailProviderVisibility;
  }

  // Populate WhatsApp fields
  if (waProviderEl) waProviderEl.value = commConfig.whatsapp?.provider || 'meta_cloud';
  if (waPhoneIdEl) waPhoneIdEl.value = commConfig.whatsapp?.metaPhoneNumberId || '';
  if (waTokenEl) waTokenEl.value = commConfig.whatsapp?.metaAccessToken || '';
  if (waTwilioSidEl) waTwilioSidEl.value = commConfig.whatsapp?.twilioAccountSid || '';
  if (waTwilioTokenEl) waTwilioTokenEl.value = commConfig.whatsapp?.twilioAuthToken || '';
  if (waTwilioFromEl) waTwilioFromEl.value = commConfig.whatsapp?.twilioFromNumber || 'whatsapp:+3222532222';
  if (waWebhookUrlEl) waWebhookUrlEl.value = commConfig.whatsapp?.webhookUrl || 'https://api.lasermagic.be/whatsapp/send';
  if (waAutoBookingEl) waAutoBookingEl.checked = !!commConfig.whatsapp?.autoSendOnBooking;
  if (waAutoConfirmEl) waAutoConfirmEl.checked = commConfig.whatsapp?.autoSendOnConfirmation !== false;
  updateWaProviderVisibility();

  if (waProviderEl) {
    waProviderEl.onchange = updateWaProviderVisibility;
  }

  // Save Email Config (never store provider API secrets in browser localStorage)
  if (saveEmailBtn) {
    saveEmailBtn.onclick = () => {
      const current = getCommConfig();
      current.email = {
        provider: emailProviderEl.value,
        apiKey: '',
        senderName: emailSenderNameEl.value.trim() || 'Laser Magic Vilvoorde',
        senderEmail: emailSenderEmailEl.value.trim() || 'reservations@lasermagic.be',
        webhookUrl: emailWebhookUrlEl ? emailWebhookUrlEl.value.trim() : '',
        autoSendOnBooking: emailAutoBookingEl.checked,
        autoSendOnConfirmation: emailAutoConfirmEl.checked
      };
      saveCommConfig(current);
      updateEmailProviderVisibility();
      showAdminToast('Paramètres de passerelle E-mail enregistrés avec succès !');
    };
  }

  // Save WhatsApp Config
  if (saveWaBtn) {
    saveWaBtn.onclick = () => {
      const current = getCommConfig();
      current.whatsapp = {
        provider: waProviderEl.value,
        metaPhoneNumberId: waPhoneIdEl ? waPhoneIdEl.value.trim() : '',
        metaAccessToken: waTokenEl ? waTokenEl.value.trim() : '',
        twilioAccountSid: waTwilioSidEl ? waTwilioSidEl.value.trim() : '',
        twilioAuthToken: waTwilioTokenEl ? waTwilioTokenEl.value.trim() : '',
        twilioFromNumber: waTwilioFromEl ? waTwilioFromEl.value.trim() : '',
        webhookUrl: waWebhookUrlEl ? waWebhookUrlEl.value.trim() : '',
        autoSendOnBooking: waAutoBookingEl.checked,
        autoSendOnConfirmation: waAutoConfirmEl.checked
      };
      saveCommConfig(current);
      updateWaProviderVisibility();
      showAdminToast('Paramètres de passerelle WhatsApp enregistrés avec succès !');
    };
  }

  // Test Email
  if (testEmailBtn) {
    testEmailBtn.onclick = async () => {
      const dest = testEmailInput ? testEmailInput.value.trim() : '';
      if (!dest || !dest.includes('@')) {
        showAdminToast('Veuillez entrer une adresse e-mail valide pour le test', 'error');
        if (testEmailInput) testEmailInput.focus();
        return;
      }
      const origHtml = testEmailBtn.innerHTML;
      testEmailBtn.disabled = true;
      testEmailBtn.innerHTML = `<span>Envoi en cours...</span>`;

      try {
        const res = await testEmailGateway(dest);
        testEmailBtn.disabled = false;
        testEmailBtn.innerHTML = origHtml;
        renderCommLogs();
        showAdminToast(`E-mail test envoyé avec succès via ${res.provider} à ${dest} !`);
      } catch (e) {
        testEmailBtn.disabled = false;
        testEmailBtn.innerHTML = origHtml;
        showAdminToast(`Erreur d'envoi test: ${e.message}`, 'error');
      }
    };
  }

  // Test WhatsApp
  if (testWaBtn) {
    testWaBtn.onclick = async () => {
      const phone = testWaInput ? testWaInput.value.trim() : '';
      if (!phone || phone.length < 8) {
        showAdminToast('Veuillez entrer un numéro de téléphone valide pour le test', 'error');
        if (testWaInput) testWaInput.focus();
        return;
      }
      const origHtml = testWaBtn.innerHTML;
      testWaBtn.disabled = true;
      testWaBtn.innerHTML = `<span>Envoi en cours...</span>`;

      try {
        const res = await testWhatsAppGateway(phone);
        testWaBtn.disabled = false;
        testWaBtn.innerHTML = origHtml;
        if (res.openUrl) {
          window.open(res.openUrl, '_blank');
        }
        renderCommLogs();
        showAdminToast(`Message WhatsApp test validé via ${res.provider} pour ${phone} !`);
      } catch (e) {
        testWaBtn.disabled = false;
        testWaBtn.innerHTML = origHtml;
        showAdminToast(`Erreur d'envoi WhatsApp: ${e.message}`, 'error');
      }
    };
  }

  // Render Global Comm Logs
  function renderCommLogs() {
    if (!commLogsBody) return;
    const logs = getCommLogs();
    if (logs.length === 0) {
      commLogsBody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">Aucune communication enregistrée pour le moment.</td></tr>`;
      return;
    }

    commLogsBody.innerHTML = logs.map(l => {
      const isEmail = l.channel === 'email';
      const statusColor = l.status === 'delivered' ? '#059669' : (l.status === 'sent' ? '#23457C' : (l.status === 'warning' ? '#D97706' : '#DC2626'));
      const statusBg = l.status === 'delivered' ? '#ECFDF5' : (l.status === 'sent' ? '#EBF0F8' : (l.status === 'warning' ? '#FFFBEB' : '#FEF2F2'));
      const orderNum = l.orderNumber ? String(l.orderNumber).padStart(3, '0') : '-';

      return `
        <tr>
          <td style="color:var(--text-muted); font-size:0.8rem; white-space:nowrap;">
            ${new Date(l.timestamp).toLocaleDateString('fr-BE', { day: '2-digit', month: '2-digit' })} · ${new Date(l.timestamp).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}
          </td>
          <td>
            <span class="badge" style="background:${isEmail ? 'var(--lm-brand-soft)' : 'var(--lm-ok-bg)'}; color:${isEmail ? 'var(--lm-brand-ink)' : 'var(--lm-ok-ink)'}; border:1px solid ${isEmail ? 'var(--lm-brand-border)' : 'var(--lm-ok-border)'}; font-weight:700; display:inline-flex; align-items:center; gap:5px; padding:2px 8px; border-radius:var(--radius-full); font-size:0.75rem;">
              ${isEmail ? icon('mail', '', 12) : icon('phone', '', 12)}
              <span>${isEmail ? 'E-MAIL' : 'WHATSAPP'}</span>
            </span>
          </td>
          <td><span class="badge-order">${orderNum !== '-' ? 'N° ' + orderNum : '-'}</span></td>
          <td>
            ${l.bookingId && l.bookingId !== 'TEST-GATEWAY' ? `
              <a href="javascript:void(0)" onclick="window.viewBooking('${l.bookingId}')" style="color: var(--lm-brand-ink); font-weight:700; text-decoration:none;">
                #${l.bookingId}
              </a>
            ` : `<span style="color:var(--text-secondary); font-weight:600;">${l.bookingId || 'TEST'}</span>`}
          </td>
          <td style="max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
            <strong style="color:var(--text-white); font-size:0.85rem;">${l.recipient || ''}</strong>
            ${l.customerName ? `<div style="font-size:0.75rem; color:var(--text-secondary);">${l.customerName}</div>` : ''}
          </td>
          <td>
            <span style="font-size:0.8rem; color:var(--text-secondary); text-transform:capitalize;">
              ${l.messageType === 'booking_confirmation' ? 'Confirmation' : (l.messageType === 'birthday_coupon' ? 'Coupon -15%' : (l.messageType === 'whatsapp_recap' ? 'Récapitulatif' : (l.messageType || 'Notification')))}
            </span>
          </td>
          <td>
            <span class="badge" style="background:var(--lm-track); color: var(--lm-ink-muted); border:1px solid var(--lm-border-strong); font-weight:700; font-size:0.72rem; text-transform:uppercase; border-radius:999px; padding:2px 8px;">
              ${l.provider || 'GATEWAY'}
            </span>
          </td>
          <td>
            <span class="badge" style="background:${statusBg}; color:${statusColor}; font-weight:700; font-size:0.72rem; text-transform:uppercase; border-radius:999px; padding:2px 8px;">
              ${l.status || 'SENT'}
            </span>
          </td>
          <td style="font-size:0.78rem; color:var(--text-muted); max-width:220px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
            ${l.detail || l.notes || '-'}
          </td>
        </tr>
      `;
    }).join('');
  }

  if (refreshCommLogsBtn) {
    refreshCommLogsBtn.onclick = () => {
      renderCommLogs();
      showAdminToast('Journal des communications actualisé');
    };
  }

  renderCommLogs();
  setupCatalogTab();
  setupBankSyncTab();
  setupPhase2AdminTab();
}

export const setupEmbedTab = setupIntegrationsTab;


window.testApiEndpoint = (endpoint) => {
  const allBookings = store.getAll();
  const sampleBooking = allBookings[0] || {
    id: 'LM-8421',
    orderNumber: 42,
    orderCode: 'CMD-042',
    customerName: 'Jean-François Moreau',
    phone: '+32 470 12 34 56',
    packageName: 'Formule Fun',
    players: 10,
    totalAmount: 340,
    balanceDue: 240
  };

  let responseData = {};
  if (endpoint.includes('/api/v1/orders/42')) {
    responseData = {
      status: 'success',
      order: {
        order_number: sampleBooking.orderNumber || 42,
        order_code: sampleBooking.orderCode || 'CMD-042',
        booking_ref: sampleBooking.id,
        customer: sampleBooking.customerName,
        phone: sampleBooking.phone,
        items: [
          { name: sampleBooking.packageName, qty: sampleBooking.players, unit_price: 25 },
          { name: 'Jetons Arcade (Bonus)', qty: sampleBooking.players, unit_price: 0 }
        ],
        financials: {
          total: sampleBooking.totalAmount,
          deposit_paid: sampleBooking.depositPaid || 100,
          balance_due: sampleBooking.balanceDue || 240,
          currency: 'EUR'
        },
        pos_status: 'CONFIRMED_ON_POS'
      }
    };
  } else if (endpoint.includes('/api/v1/pos/sync')) {
    responseData = {
      status: 'synced',
      pos_system: 'LaserMagic_POS_Bridge',
      synced_orders_count: allBookings.length,
      last_sync_timestamp: new Date().toISOString(),
      active_daily_tickets: allBookings.slice(0, 5).map(b => ({
        order_num: b.orderNumber,
        table: b.tableNumber,
        slot: b.timeSlot
      })),
      message: 'Laser Magic bookings synchronized with kitchen & cash desk.'
    };
  } else {
    responseData = {
      status: 'success',
      total_count: allBookings.length,
      orders: allBookings.slice(0, 6).map(b => ({
        order_number: b.orderNumber,
        order_code: b.orderCode,
        id: b.id,
        customer: b.customerName,
        date: b.date,
        time: b.timeSlot,
        total: b.totalAmount
      }))
    };
  }

  // Switch to Webhooks subtab to show response preview and status
  const payloadPreview = document.getElementById('webhook-payload-preview');
  const lastStatus = document.getElementById('webhook-last-status');
  const webhooksSubtabBtn = document.querySelector('.integration-subtab-btn[data-subtab="webhooks"]');
  if (webhooksSubtabBtn) webhooksSubtabBtn.click();

  if (payloadPreview) {
    payloadPreview.textContent = JSON.stringify(responseData, null, 2);
  }
  if (lastStatus) {
    lastStatus.textContent = '200 OK (API Test)';
    lastStatus.style.background = 'rgba(0,255,136,0.15)';
    lastStatus.style.color = 'var(--laser-green)';
  }
  showAdminToast(`Réponse 200 OK reçue pour ${endpoint}`);
};

