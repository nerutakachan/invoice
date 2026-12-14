function escapeHtml(str) {
	return String(str == null ? `` : str)
		.replace(/&/g, `&amp;`)
		.replace(/</g, `&lt;`)
		.replace(/>/g, `&gt;`)
		.replace(/"/g, `&quot;`)
		.replace(/'/g, `&#39;`);
}

function refreshIcons() {
	if (window.lucide && typeof window.lucide.createIcons === `function`) {
		window.lucide.createIcons();
	}
}
