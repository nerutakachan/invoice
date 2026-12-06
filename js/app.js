document.addEventListener('DOMContentLoaded', () => {
  let state = { ...initialInvoiceData };

  renderPreview(state, 1);

  initModal((updatedInfo) => {
    state = { ...state, ...updatedInfo };
    renderPreview(state, 1);
  });
});