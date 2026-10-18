export const codeOf = (url) => (String(url || '').match(/[a-z]{3}-[a-z]{4}-[a-z]{3}/) || [])[0];
