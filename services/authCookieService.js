const ACCESS_COOKIE_MAX_AGE = 15 * 60 * 1000;
const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const accessCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
};

const refreshCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/api/auth',
};

const setAuthCookies = (res, accessToken, refreshToken) => {
    res.cookie('access', accessToken, { ...accessCookieOptions, maxAge: ACCESS_COOKIE_MAX_AGE });
    res.cookie('refresh', refreshToken, { ...refreshCookieOptions, maxAge: REFRESH_COOKIE_MAX_AGE });
};

const clearAuthCookies = (res) => {
    res.clearCookie('access', accessCookieOptions);
    res.clearCookie('refresh', refreshCookieOptions);
};

module.exports = {
    ACCESS_COOKIE_MAX_AGE,
    REFRESH_COOKIE_MAX_AGE,
    accessCookieOptions,
    refreshCookieOptions,
    setAuthCookies,
    clearAuthCookies,
};
