// 66-book Protestant canon. osis = OpenBible.info cross-reference book codes (OSIS),
// step = STEPBible TAHOT/TAGNT book codes, chapters = KJV chapter count.
export const BOOKS = [
  ['Gen','Genesis','Gen','Gen',50],['Exod','Exodus','Exod','Exo',40],['Lev','Leviticus','Lev','Lev',27],
  ['Num','Numbers','Num','Num',36],['Deut','Deuteronomy','Deut','Deu',34],['Josh','Joshua','Josh','Jos',24],
  ['Judg','Judges','Judg','Jdg',21],['Ruth','Ruth','Ruth','Rut',4],['1Sam','1 Samuel','1 Sam','1Sa',31],
  ['2Sam','2 Samuel','2 Sam','2Sa',24],['1Kgs','1 Kings','1 Kgs','1Ki',22],['2Kgs','2 Kings','2 Kgs','2Ki',25],
  ['1Chr','1 Chronicles','1 Chr','1Ch',29],['2Chr','2 Chronicles','2 Chr','2Ch',36],['Ezra','Ezra','Ezra','Ezr',10],
  ['Neh','Nehemiah','Neh','Neh',13],['Esth','Esther','Esth','Est',10],['Job','Job','Job','Job',42],
  ['Ps','Psalms','Ps','Psa',150],['Prov','Proverbs','Prov','Pro',31],['Eccl','Ecclesiastes','Eccl','Ecc',12],
  ['Song','Song of Solomon','Song','Sng',8],['Isa','Isaiah','Isa','Isa',66],['Jer','Jeremiah','Jer','Jer',52],
  ['Lam','Lamentations','Lam','Lam',5],['Ezek','Ezekiel','Ezek','Ezk',48],['Dan','Daniel','Dan','Dan',12],
  ['Hos','Hosea','Hos','Hos',14],['Joel','Joel','Joel','Jol',3],['Amos','Amos','Amos','Amo',9],
  ['Obad','Obadiah','Obad','Oba',1],['Jonah','Jonah','Jonah','Jon',4],['Mic','Micah','Mic','Mic',7],
  ['Nah','Nahum','Nah','Nam',3],['Hab','Habakkuk','Hab','Hab',3],['Zeph','Zephaniah','Zeph','Zep',3],
  ['Hag','Haggai','Hag','Hag',2],['Zech','Zechariah','Zech','Zec',14],['Mal','Malachi','Mal','Mal',4],
  ['Matt','Matthew','Matt','Mat',28],['Mark','Mark','Mark','Mrk',16],['Luke','Luke','Luke','Luk',24],
  ['John','John','John','Jhn',21],['Acts','Acts','Acts','Act',28],['Rom','Romans','Rom','Rom',16],
  ['1Cor','1 Corinthians','1 Cor','1Co',16],['2Cor','2 Corinthians','2 Cor','2Co',13],['Gal','Galatians','Gal','Gal',6],
  ['Eph','Ephesians','Eph','Eph',6],['Phil','Philippians','Phil','Php',4],['Col','Colossians','Col','Col',4],
  ['1Thess','1 Thessalonians','1 Thess','1Th',5],['2Thess','2 Thessalonians','2 Thess','2Th',3],
  ['1Tim','1 Timothy','1 Tim','1Ti',6],['2Tim','2 Timothy','2 Tim','2Ti',4],['Titus','Titus','Titus','Tit',3],
  ['Phlm','Philemon','Phlm','Phm',1],['Heb','Hebrews','Heb','Heb',13],['Jas','James','Jas','Jas',5],
  ['1Pet','1 Peter','1 Pet','1Pe',5],['2Pet','2 Peter','2 Pet','2Pe',3],['1John','1 John','1 John','1Jn',5],
  ['2John','2 John','2 John','2Jn',1],['3John','3 John','3 John','3Jn',1],['Jude','Jude','Jude','Jud',1],
  ['Rev','Revelation','Rev','Rev',22],
].map(([osis, name, abbr, step, chapters], id) => ({ id, osis, name, abbr, step, testament: id < 39 ? 'OT' : 'NT', chapters }));

export const refKey = (b, c, v) => b * 1000000 + c * 1000 + v;
