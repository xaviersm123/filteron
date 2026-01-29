import { PrismaClient } from "@prisma/client";

declare global {
  var prismaGlobal: PrismaClient;
}

const patchedUrl = process.env.DATABASE_URL 
  ? (process.env.DATABASE_URL.includes("?") 
      ? process.env.DATABASE_URL + "&pool_timeout=60&connect_timeout=60" 
      : process.env.DATABASE_URL + "?pool_timeout=60&connect_timeout=60")
  : undefined;

const options = patchedUrl ? { datasources: { db: { url: patchedUrl } } } : undefined;

if (process.env.NODE_ENV !== "production") {
  if (!global.prismaGlobal) {
    global.prismaGlobal = new PrismaClient(options);
  }
}

const prisma = global.prismaGlobal ?? new PrismaClient(options);

export default prisma;
