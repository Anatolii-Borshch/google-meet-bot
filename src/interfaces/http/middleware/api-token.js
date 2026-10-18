function createApiTokenGuard(token) {
  return (req, url) => {
    if (!token) return true;
    const given = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('token');
    return given === token;
  };
}

module.exports = { createApiTokenGuard };
