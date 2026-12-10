import { createServer } from 'node:net';

for (const [port, host] of [[3000, '::'], [5000, '127.0.0.1']]) {
    try {
        await new Promise((resolve, reject) => {
            const probe = createServer();
            probe.once('error', reject);
            probe.listen({ port, host, exclusive: true }, () => probe.close(resolve));
        });
    } catch (error) {
        console.error(`Cannot bind development port ${port} (${error.code ?? 'unknown error'}). Check listener ownership before restarting.`);
        process.exitCode = 1;
    }
}
