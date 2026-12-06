function initModal(onSave) {
  const modal = document.getElementById('invoice-modal');
  const openBtn = document.getElementById('open-modal-btn');
  const closeBtn = document.getElementById('close-modal-btn');
  const saveBtn = document.getElementById('save-modal-btn');

  openBtn.addEventListener('click', () => modal.classList.remove('hidden'));
  closeBtn.addEventListener('click', () => modal.classList.add('hidden'));

  saveBtn.addEventListener('click', () => {
    const updatedInfo = {
      client: document.getElementById('modal-client').value,
      title: document.getElementById('modal-title').value,
      date: document.getElementById('modal-date').value,
      dueDate: document.getElementById('modal-due').value,
      invoiceNo: document.getElementById('modal-no').value
    };
    onSave(updatedInfo);
    modal.classList.add('hidden');
  });
}