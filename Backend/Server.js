import 'dotenv/config'
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import connectDB from './config/mongodb.js';
import connectCloudinary from './config/cloudinary.js';
import { checkEnv } from './config/env.js';
import { describeEmail, emailsInFlight } from './utils/email.js';
import app from './app.js';
import { LEGACY_SIZES_FILTER } from './scripts/migrate-sizes.js';
import { expireUnpaidOrders } from './services/orderService.js';
import { attachRealtime, closeRealtime } from './services/realtime.js';

const port = process.env.PORT || 4004;

// Stop before starting when a required setting is missing
const { errors, warnings } = checkEnv();
for (const warning of warnings) console.warn(`Warning: ${warning}`);
if (errors.length) {
    console.error(`The server can't start:\n${errors.map((error) => `- ${error}`).join('\n')}`);
    process.exit(1);
}

console.log(`Emails go through ${describeEmail()}`);

process.on('unhandledRejection', (reason) => console.error('Unhandled promise rejection:', reason));

connectCloudinary();

const start = async () => {
    try {
        await connectDB();
    } catch (error) {
        console.error('Could not connect to MongoDB:', error.message);
        process.exit(1);
    }

    // Products saved before v2 show no sizes until they are converted
    const legacy = await mongoose.connection.collection('products').countDocuments(LEGACY_SIZES_FILTER)
    if (legacy > 0) {
        console.warn(`${legacy} product(s) still use the old sizes format. Run: npm run migrate:sizes`)
    }

    // Live updates (Socket.io) share the API's port
    const server = createServer(app)
    // Keep idle connections open longer than the host's load balancer does, so it never
    // sends a request down a connection the server is closing
    server.keepAliveTimeout = 65 * 1000
    server.headersTimeout = 66 * 1000
    attachRealtime(server)
    server.listen(port,()=>{
        console.log(`Server is running at port ${port}`);
    })

    // Every 5 minutes, remove online orders left unpaid for 30 minutes and return their stock.
    // On hosts that don't keep the server running (Vercel), use /api/cron/expire-orders instead.
    let expiry = null
    if (!process.env.VERCEL) {
        const expire = () => expireUnpaidOrders()
            .then((result) => { if (result.removed || result.paid) console.log('Unpaid orders checked:', result) })
            .catch((error) => console.log('Unpaid order cleanup failed:', error))
        expiry = setInterval(expire, 5 * 60 * 1000)
        expiry.unref()
        expire()
    }

    // Hosts stop the old server with SIGTERM when a new version goes live. Finish the
    // requests in progress, then close the database connection.
    let stopping = false
    const shutdown = (signal) => {
        if (stopping) return
        stopping = true
        console.log(`${signal} received, shutting down`)
        clearInterval(expiry)
        // Give up waiting after 10 seconds
        setTimeout(() => process.exit(1), 10 * 1000).unref()
        server.close(async () => {
            // Let emails already on their way finish
            await emailsInFlight()
            await mongoose.disconnect().catch(() => {})
            process.exit(0)
        })
        // Live-update sockets and idle keep-alive connections would hold the server open
        closeRealtime().catch(() => {})
        server.closeIdleConnections()
    }
    process.on('SIGTERM', () => shutdown('SIGTERM'))
    process.on('SIGINT', () => shutdown('SIGINT'))
}

start()
