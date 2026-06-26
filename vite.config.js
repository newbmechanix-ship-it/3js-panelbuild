import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const cockpitExportRoot = fileURLToPath(new URL('./exports/cockpit-builder/', import.meta.url));

function sanitizeSegment(value) {
  return String(value || 'item')
    .replace(/[^a-zA-Z0-9._ -]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .trim() || 'item';
}

function sanitizeRelativePath(value) {
  return String(value || 'file.txt')
    .split(/[\\/]+/)
    .filter((segment) => segment && segment !== '..')
    .map(sanitizeSegment)
    .join('/');
}

function cockpitBuilderExportPlugin() {
  return {
    name: '3js-panelbuild-export',
    configureServer(server) {
      server.middlewares.use('/api/cockpit-builder/save', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const projectName = sanitizeSegment(payload.projectName || `cockpit_export_${Date.now()}`);
          const projectRoot = join(cockpitExportRoot, projectName);
          const files = Array.isArray(payload.files) ? payload.files : [];

          for (const file of files) {
            const relativePath = sanitizeRelativePath(file.path);
            const target = join(projectRoot, relativePath);
            if (!target.startsWith(projectRoot)) throw new Error(`Invalid export path: ${file.path}`);
            await mkdir(dirname(target), { recursive: true });
            const content = file.encoding === 'base64'
              ? Buffer.from(String(file.content || ''), 'base64')
              : String(file.content || '');
            await writeFile(target, content);
          }

          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, path: projectRoot, fileCount: files.length }));
        } catch (error) {
          res.statusCode = 500;
          res.end(error instanceof Error ? error.message : String(error));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [cockpitBuilderExportPlugin()],
  server: {
    port: 5173,
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
      },
    },
  },
});
