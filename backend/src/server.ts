import app from './app.js';
import { env } from './lib/env.js';
import { connectDB, disconnectDB } from './lib/prisma.js';

const server = app.listen(env.PORT, () => {
  console.log(`Server running on port ${env.PORT}`);
});

connectDB().catch((err) => {
  console.error('Failed to connect to database on startup:', err);
});

// Handle unhandled promise rejections (e.g., database connection errors)
process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err);
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    disconnectDB()
      .catch((err) => {
        console.error('Failed to disconnect database:', err);
      })
      .finally(() => {
        process.exit(0);
      });
  });
});
