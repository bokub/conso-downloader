(function () {
  'use strict';

  const PATTERN = /donnees-energetiques\?mesuresTypeCode=COURBE&mesuresCorrigees=false&typeDonnees=(CONS|PROD)/;
  const MAX_DOWNLOADS = 150;

  let capturedUrl = null;
  let isProd = null;
  let downloadButton = null;
  let errorWeeksContainer = null;
  let isDownloading = false;
  const errorWeeks = new Set();

  const buttonColor = 'linear-gradient(to right, #3b82f6, #06b6d4)';

  function createDownloadButton() {
    if (downloadButton) {
      return;
    }

    const form = document.querySelector('filtres form');
    if (!form) {
      console.log('⏳ Attente formulaire...');
      setTimeout(createDownloadButton, 2000);
      return;
    }

    downloadButton = document.createElement('button');
    downloadButton.type = 'button';
    downloadButton.textContent = 'Télécharger tout mon historique';
    downloadButton.disabled = true;
    downloadButton.style.cssText = `
      width: 100%;
      padding: 14px 16px 15px;
      background-image: linear-gradient(#aaa);
      color: #fff;
      border: none;
      font-size: 16px;
      font-weight: bold;
      cursor: not-allowed;
      border-radius: 4px;
      transition: background-image 0.2s;
    `;

    downloadButton.onmouseover = () => {
      if (!downloadButton.disabled) {
        downloadButton.style.opacity = '0.8';
      }
    };
    downloadButton.onmouseout = () => {
      if (!downloadButton.disabled) {
        downloadButton.style.opacity = '1';
      }
    };

    errorWeeksContainer = document.createElement('div');
    errorWeeksContainer.style.cssText = `
      margin-top: 8px;
      color: #b91c1c;
      font-size: 13px;
      line-height: 1.4;
    `;
    errorWeeksContainer.setAttribute('aria-live', 'polite');

    downloadButton.onclick = handleDownload;

    form.appendChild(downloadButton);
    form.appendChild(errorWeeksContainer);
    console.log('✅ Bouton de téléchargement ajouté');
  }

  async function handleDownload() {
    if (isDownloading || !capturedUrl) {
      return;
    }

    isDownloading = true;
    disableButton();
    errorWeeks.clear();
    errorWeeksContainer.textContent = '';

    try {
      const data = await downloadAllHistory();
      if (data.length > 0) {
        downloadCSV(data);
        downloadButton.textContent = '✅ Téléchargement terminé !';
        downloadButton.style.backgroundImage = buttonColor;
      }
    } catch (e) {
      console.error('❌ Erreur téléchargement:', e);
      downloadButton.textContent = '❌ Erreur';
    } finally {
      setTimeout(() => {
        downloadButton.textContent = 'Télécharger tout mon historique';
        enableButton();
        isDownloading = false;
      }, 2000);
    }
  }

  function enableButton() {
    if (downloadButton) {
      downloadButton.style.backgroundImage = buttonColor;
      downloadButton.style.cursor = 'pointer';
      downloadButton.disabled = false;
    }
  }

  function disableButton() {
    if (downloadButton) {
      downloadButton.disabled = true;
      downloadButton.style.cursor = 'not-allowed';
      downloadButton.style.backgroundImage = 'linear-gradient(#aaa)';
    }
  }

  function formatDate(date) {
    return [
      date.getUTCDate().toString().padStart(2, '0'),
      (date.getUTCMonth() + 1).toString().padStart(2, '0'),
      date.getUTCFullYear(),
    ].join('/');
  }

  async function downloadAllHistory() {
    const allData = [];
    let currentDate = new Date();
    currentDate.setDate(currentDate.getDate() - 7);
    let requestCount = 0;

    console.log('🚀 Début téléchargement historique');

    while (requestCount < MAX_DOWNLOADS) {
      const dateStr = currentDate.toISOString().split('T')[0];

      const prettyDate = [
        currentDate.getDate().toString().padStart(2, '0'),
        (currentDate.getMonth() + 1).toString().padStart(2, '0'),
        currentDate.getFullYear(),
      ].join('/');

      downloadButton.textContent = `Téléchargement ${prettyDate}...`;

      let reachedEndOfHistory = false;
      let canRetry = true;
      while (requestCount < MAX_DOWNLOADS) {
        requestCount++;
        try {
          const urlObj = new URL(capturedUrl, window.location.origin);
          urlObj.searchParams.set('dateDebut', dateStr);

          const response = await fetchData(urlObj.toString());
          disableButton();
          const root = isProd ? response?.prod : response?.cons;
          const data = root?.aggregats?.heure?.donnees || [];

          console.log(`📅 ${dateStr}: ${data.length} enregistrements`);

          if (data.length === 0) {
            console.log('⚠️ Aucune donnée - Passage à la semaine précédente');
          } else {
            allData.push(...data);
          }
          break;
        } catch (e) {
          console.log(`❌ Erreur pour ${dateStr}:`, e.message);

          if (isEndOfHistoryError(e)) {
            console.log('⚠️ Fin de l’historique atteinte');
            reachedEndOfHistory = true;
            break;
          }

          if (!canRetry || requestCount >= MAX_DOWNLOADS) {
            if (!errorWeeks.has(dateStr)) {
              errorWeeks.add(dateStr);
              const startDate = new Date(`${dateStr}T00:00:00Z`);
              const endDate = new Date(startDate);
              endDate.setUTCDate(endDate.getUTCDate() + 6);

              const errorLine = document.createElement('div');
              errorLine.textContent = `Erreur: impossible de récupérer les données du ${formatDate(startDate)} au ${formatDate(endDate)}`;
              errorWeeksContainer.appendChild(errorLine);
            }
            break;
          }
          canRetry = false;
          console.log('🔁 Nouvelle tentative');
        }
      }
      if (reachedEndOfHistory) {
        break;
      }

      currentDate.setDate(currentDate.getDate() - 7);
    }

    console.log(`🎉 Total: ${allData.length} enregistrements`);
    return allData;
  }

  function fetchData(url) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.withCredentials = true;

      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch (e) {
            reject(new Error('Erreur parsing JSON'));
          }
        } else {
          const error = new Error(`HTTP ${xhr.status}`);
          error.status = xhr.status;
          error.responseText = xhr.responseText;
          reject(error);
        }
      };

      xhr.onerror = () => reject(new Error('Erreur réseau'));
      xhr.ontimeout = () => reject(new Error('Timeout'));

      xhr.send();
    });
  }

  function isEndOfHistoryError(error) {
    if (error.status !== 400 || typeof error.responseText !== 'string') {
      return false;
    }

    try {
      return JSON.parse(error.responseText).code === 'ERREUR_DATE_DEBUT_CDC';
    } catch (e) {
      return false;
    }
  }

  function downloadCSV(data) {
    data.sort((a, b) => new Date(a.dateDebut) - new Date(b.dateDebut));

    let csv = 'debut;fin;kW\n';
    data.forEach((row) => {
      csv += `${row.dateDebut};${row.dateFin};"${row.valeur.toString().replace('.', ',')}"\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;

    const prmMatch = capturedUrl.match(/prms\/(\d+)/);
    link.download = `historique_${isProd ? 'prod' : 'conso'}_${prmMatch[1]}_${new Date().toISOString().split('T')[0]}.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    console.log('📥 CSV téléchargé');
  }

  const originalFetch = window.fetch.bind(window);

  window.fetch = function (...args) {
    const [url] = args;
    const urlStr = typeof url === 'string' ? url : url.url;

    const matches = PATTERN.exec(urlStr);
    if (matches) {
      capturedUrl = urlStr;
      isProd = matches[1] === 'PROD';

      console.log(`✅ URL capturée - mode ${isProd ? 'production' : 'consommation'}`);
      enableButton();
    }

    return originalFetch.apply(this, args);
  };

  console.log('✅ Conso Downloader prêt à démarrer');

  createDownloadButton();
})();
