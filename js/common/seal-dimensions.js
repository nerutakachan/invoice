function validSealWidthMm(value) {
	return Number.isInteger(value) && value >= 5 && value <= 30;
}

function sealWidthPxFromMm(width) {
	return Math.max(16, Math.min(96, Math.round(width * 96 / 25.4)));
}

function initialSealWidthMm(mm, px, hasImage, preference) {
	if (validSealWidthMm(mm)) return mm;
	if (hasImage) {
		const legacyWidth = Math.max(16, Math.min(96, Number(px) || 32));
		return Math.max(5, Math.min(30, Math.round(legacyWidth * 25.4 / 96)));
	}
	return preference.get();
}

function createSealWidthPreference(storageKey) {
	let lastWidth;
	return {
		get() {
			if (lastWidth !== undefined) return lastWidth;
			lastWidth = 21;
			try {
				const value = Number(localStorage.getItem(storageKey));
				if (validSealWidthMm(value)) lastWidth = value;
			} catch { /* Keep the in-memory preference when storage is unavailable. */ }
			return lastWidth;
		},
		set(width) {
			if (!validSealWidthMm(width)) return;
			lastWidth = width;
			try { localStorage.setItem(storageKey, String(width)); }
			catch { /* The in-memory preference is still usable. */ }
		}
	};
}

const cloudSealWidthPreference = createSealWidthPreference('invoice-cloud-auth-qa:lastSealWidthMm');

function readSealWidthMm(input) {
	const width = input.valueAsNumber;
	if (!validSealWidthMm(width)) throw new Error(`印影の表示幅は5〜30mmの整数で指定してください。`);
	return width;
}

function sealHeightError(widthMm, imageWidth, imageHeight) {
	if (imageWidth <= 0 || imageHeight <= 0 || widthMm * imageHeight > 30 * imageWidth) {
		return `印影の高さは30mmまでです。表示幅または切り抜き範囲を調整してください。`;
	}
	return ``;
}

if (typeof module !== `undefined` && module.exports) module.exports = { validSealWidthMm };
