const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const attachPatientStatus = (httpServer, corsOptions) => {
  const io = new Server(httpServer, { cors: corsOptions });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication required'));

    try {
      const user = jwt.verify(token, process.env.JWT_SECRET_KEY);
      if (user.role !== 'doctor') return next(new Error('Doctors only'));
      socket.data.user = user;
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
