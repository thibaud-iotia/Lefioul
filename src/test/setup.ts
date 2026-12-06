import '@testing-library/jest-dom/vitest';

// jsdom has no object URLs (the map's tile queue shows downloaded tiles through them).
let objectUrls = 0;
URL.createObjectURL ??= () => `blob:test/${++objectUrls}`;
URL.revokeObjectURL ??= () => undefined;
