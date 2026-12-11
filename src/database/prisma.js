const { PrismaClient } = require("@prisma/client");

// Até 10 conexões em paralelo (o padrão do Prisma depende do número de CPUs e costuma ser 3 a 5 em servidores pequenos).
function datasourceUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', process.env.DATABASE_POOL_SIZE || '10');
    return url.toString();
  } catch { return raw; }
}

const url = datasourceUrl();
const prisma = new PrismaClient(url ? { datasourceUrl: url } : undefined);

module.exports = prisma;