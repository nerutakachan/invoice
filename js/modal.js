// モーダルダイアログの表示・操作
function initModal() {
  const modalOverlay = document.getElementById('modal-overlay');
  const openBtn = document.getElementById('btn-open-modal');
  const closeBtn = document.getElementById('btn-close-modal');

  if (openBtn && modalOverlay) {
    openBtn.addEventListener('click', () => {
      // Sync values to modal fields before opening
      if (document.getElementById('modal-meta-client') && document.getElementById('meta-client')) {
        document.getElementById('modal-meta-client').value = document.getElementById('meta-client').value || '';
      }
      if (document.getElementById('modal-meta-date') && document.getElementById('meta-date')) {
        document.getElementById('modal-meta-date').value = document.getElementById('meta-date').value || '';
      }
      if (document.getElementById('modal-meta-invno') && document.getElementById('meta-invno')) {
        document.getElementById('modal-meta-invno').value = document.getElementById('meta-invno').value || '';
      }
      if (document.getElementById('modal-meta-bank') && document.getElementById('meta-bank')) {
        document.getElementById('modal-meta-bank').value = document.getElementById('meta-bank').value || '';
      }
      if (document.getElementById('modal-meta-account') && document.getElementById('meta-account')) {
        document.getElementById('modal-meta-account').value = document.getElementById('meta-account').value || '';
      }
      if (document.getElementById('modal-meta-notes') && document.getElementById('meta-notes')) {
        document.getElementById('modal-meta-notes').value = document.getElementById('meta-notes').value || '';
      }
      modalOverlay.classList.remove('hidden');
    });
  }

  if (closeBtn && modalOverlay) {
    closeBtn.addEventListener('click', () => {
      modalOverlay.classList.add('hidden');
    });
  }
}
