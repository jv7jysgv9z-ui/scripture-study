// Usage: node build-books.mjs <outDir>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKS } from './books-meta.mjs';
const out = process.argv[2];
if (!out) throw new Error('usage: build-books.mjs <outDir>');
const books = BOOKS.map(({ id, osis, name, abbr, testament, chapters }) => ({ id, osis, name, abbr, testament, chapters }));
writeFileSync(join(out, 'books.json'), JSON.stringify(books));
console.log('books.json', books.length);
