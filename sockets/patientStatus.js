const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const attachPatientStatus = (httpServer, corsOptions) => {
  const io = new Server(httpServer, { cors: corsOptions });

  io.use((socket, next) => {
    const cookieHeader = socket.handshake.headers.cookie || '';
    const accessCookie = cookieHeader
      .split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('access='));
    const token = accessCookie ? decodeURIComponent(accessCookie.slice('access='.length)) : null;
    if (!token) return next(new Error('Authentication required'));

    try {
      const user = jwt.verify(token, process.env.JWT_SECRET_KEY, { algorithms: ['HS256'] });
      if (user.role !== 'doctor') return next(new Error('Doctors only'));
      socket.data.user = { id: user.sub, sub: user.sub, role: user.role };
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`doctor:${socket.data.user.id}`);
  });

  return io;
};

module.exports = { attachPatientStatus };
