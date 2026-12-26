/**
 * Google Sheets vocabulary loader for Cloudflare Workers.
 * Fetches live public Google Sheets via GViz JSON + tab auto-discovery,
 * and falls back seamlessly to the bundled 110 Thai + 110 English elementary words.
 */

export const DEFAULT_SPREADSHEET_ID = '1Xg0o5PWx3IZIxCbXvIn-anwFNNkIyM0Q1EsG6KVfqsU';

const HEADER_LABELS = new Set(['คำศัพท์', 'word', 'words', 'vocab', 'vocabulary', 'item', 'คำ', 'ชื่อ']);

const FALLBACK_TABS = {
  ภาษาไทย: [
    ['แมว', 'สัตว์'], ['หมา', 'สัตว์'], ['ช้าง', 'สัตว์'], ['สิงโต', 'สัตว์'], ['เสือ', 'สัตว์'],
    ['กระต่าย', 'สัตว์'], ['ปลา', 'สัตว์'], ['นก', 'สัตว์'], ['เป็ด', 'สัตว์'], ['ไก่', 'สัตว์'],
    ['เต่า', 'สัตว์'], ['กบ', 'สัตว์'], ['ลิง', 'สัตว์'], ['ม้า', 'สัตว์'], ['วัว', 'สัตว์'],
    ['หมู', 'สัตว์'], ['แพะ', 'สัตว์'], ['แกะ', 'สัตว์'], ['หมี', 'สัตว์'], ['ยีราฟ', 'สัตว์'],
    ['ม้าลาย', 'สัตว์'], ['โลมา', 'สัตว์'], ['วาฬ', 'สัตว์'], ['ผีเสื้อ', 'สัตว์'], ['ผึ้ง', 'สัตว์'],
    ['แอปเปิล', 'ผลไม้'], ['กล้วย', 'ผลไม้'], ['ส้ม', 'ผลไม้'], ['มะม่วง', 'ผลไม้'], ['แตงโม', 'ผลไม้'],
    ['องุ่น', 'ผลไม้'], ['สับปะรด', 'ผลไม้'], ['มะละกอ', 'ผลไม้'], ['ทุเรียน', 'ผลไม้'], ['เงาะ', 'ผลไม้'],
    ['มังคุด', 'ผลไม้'], ['มะพร้าว', 'ผลไม้'], ['สตรอว์เบอร์รี', 'ผลไม้'], ['เชอร์รี', 'ผลไม้'], ['ชมพู่', 'ผลไม้'],
    ['ข้าวผัด', 'อาหาร'], ['ไข่เจียว', 'อาหาร'], ['ก๋วยเตี๋ยว', 'อาหาร'], ['ขนมปัง', 'อาหาร'], ['ไอศกรีม', 'อาหาร'],
    ['เค้ก', 'อาหาร'], ['พิซซ่า', 'อาหาร'], ['นมสด', 'อาหาร'], ['น้ำส้ม', 'อาหาร'], ['ลูกอม', 'อาหาร'],
    ['ดินสอ', 'อุปกรณ์การเรียน'], ['ยางลบ', 'อุปกรณ์การเรียน'], ['ไม้บรรทัด', 'อุปกรณ์การเรียน'], ['สมุด', 'อุปกรณ์การเรียน'], ['หนังสือ', 'อุปกรณ์การเรียน'],
    ['ปากกา', 'อุปกรณ์การเรียน'], ['สีเทียน', 'อุปกรณ์การเรียน'], ['กรรไกร', 'อุปกรณ์การเรียน'], ['กระเป๋า', 'อุปกรณ์การเรียน'], ['โต๊ะ', 'ของใช้'],
    ['เก้าอี้', 'ของใช้'], ['นาฬิกา', 'ของใช้'], ['ร่ม', 'ของใช้'], ['แก้วน้ำ', 'ของใช้'], ['ช้อน', 'ของใช้'],
    ['ส้อม', 'ของใช้'], ['จาน', 'ของใช้'], ['หมอน', 'ของใช้'], ['ผ้าห่ม', 'ของใช้'], ['แปรงสีฟัน', 'ของใช้'],
    ['สบู่', 'ของใช้'], ['รองเท้า', 'ของใช้'], ['หมวก', 'ของใช้'], ['แว่นตา', 'ของใช้'], ['ลูกบอล', 'ของเล่น'],
    ['ดวงอาทิตย์', 'ธรรมชาติ'], ['ดวงจันทร์', 'ธรรมชาติ'], ['ดาว', 'ธรรมชาติ'], ['ก้อนเมฆ', 'ธรรมชาติ'], ['สายรุ้ง', 'ธรรมชาติ'],
    ['ฝน', 'ธรรมชาติ'], ['ต้นไม้', 'ธรรมชาติ'], ['ดอกไม้', 'ธรรมชาติ'], ['ภูเขา', 'ธรรมชาติ'], ['ทะเล', 'ธรรมชาติ'],
    ['แม่น้ำ', 'ธรรมชาติ'], ['น้ำตก', 'ธรรมชาติ'], ['ใบไม้', 'ธรรมชาติ'], ['ลม', 'ธรรมชาติ'], ['หิมะ', 'ธรรมชาติ'],
    ['บ้าน', 'สถานที่'], ['โรงเรียน', 'สถานที่'], ['ตลาด', 'สถานที่'], ['วัด', 'สถานที่'], ['สวนสัตว์', 'สถานที่'],
    ['โรงพยาบาล', 'สถานที่'], ['สนามเด็กเล่น', 'สถานที่'], ['รถยนต์', 'ยานพาหนะ'], ['รถไฟ', 'ยานพาหนะ'], ['เครื่องบิน', 'ยานพาหนะ'],
    ['เรือ', 'ยานพาหนะ'], ['จักรยาน', 'ยานพาหนะ'], ['รถเมล์', 'ยานพาหนะ'], ['จรวด', 'ยานพาหนะ'], ['คุณครู', 'อาชีพ'],
    ['คุณหมอ', 'อาชีพ'], ['ตำรวจ', 'อาชีพ'], ['พยาบาล', 'อาชีพ'], ['ชาวนา', 'อาชีพ'], ['พ่อครัว', 'อาชีพ'],
  ],
  English: [
    ['Cat', 'แมว'], ['Dog', 'สุนัข'], ['Bird', 'นก'], ['Fish', 'ปลา'], ['Duck', 'เป็ด'],
    ['Pig', 'หมู'], ['Cow', 'วัว'], ['Lion', 'สิงโต'], ['Tiger', 'เสือ'], ['Bear', 'หมี'],
    ['Frog', 'กบ'], ['Bee', 'ผึ้ง'], ['Ant', 'มด'], ['Monkey', 'ลิง'], ['Rabbit', 'กระต่าย'],
    ['Turtle', 'เต่า'], ['Horse', 'ม้า'], ['Sheep', 'แกะ'], ['Goat', 'แพะ'], ['Snake', 'งู'],
    ['Panda', 'แพนด้า'], ['Zebra', 'ม้าลาย'], ['Whale', 'วาฬ'], ['Shark', 'ฉลาม'], ['Elephant', 'ช้าง'],
    ['Apple', 'แอปเปิล'], ['Banana', 'กล้วย'], ['Orange', 'ส้ม'], ['Mango', 'มะม่วง'], ['Grape', 'องุ่น'],
    ['Melon', 'เมลอน'], ['Lemon', 'มะนาว'], ['Peach', 'ลูกพีช'], ['Cherry', 'เชอร์รี'], ['Pear', 'ลูกแพร์'],
    ['Rice', 'ข้าว'], ['Egg', 'ไข่'], ['Bread', 'ขนมปัง'], ['Cake', 'เค้ก'], ['Milk', 'นม'],
    ['Water', 'น้ำ'], ['Juice', 'น้ำผลไม้'], ['Pizza', 'พิซซ่า'], ['Candy', 'ลูกอม'], ['Cookie', 'คุกกี้'],
    ['Cheese', 'ชีส'], ['Soup', 'ซุป'], ['Salad', 'สลัด'], ['Ice cream', 'ไอศกรีม'], ['Honey', 'น้ำผึ้ง'],
    ['Book', 'หนังสือ'], ['Pen', 'ปากกา'], ['Pencil', 'ดินสอ'], ['Ruler', 'ไม้บรรทัด'], ['Eraser', 'ยางลบ'],
    ['Bag', 'กระเป๋า'], ['Desk', 'โต๊ะเรียน'], ['Chair', 'เก้าอี้'], ['Paper', 'กระดาษ'], ['Crayon', 'สีเทียน'],
    ['Clock', 'นาฬิกา'], ['Cup', 'ถ้วย'], ['Spoon', 'ช้อน'], ['Fork', 'ส้อม'], ['Plate', 'จาน'],
    ['Bed', 'เตียง'], ['Lamp', 'โคมไฟ'], ['Door', 'ประตู'], ['Window', 'หน้าต่าง'], ['Key', 'กุญแจ'],
    ['Hat', 'หมวก'], ['Shoe', 'รองเท้า'], ['Sock', 'ถุงเท้า'], ['Umbrella', 'ร่ม'], ['Ball', 'ลูกบอล'],
    ['Sun', 'ดวงอาทิตย์'], ['Moon', 'ดวงจันทร์'], ['Star', 'ดาว'], ['Cloud', 'ก้อนเมฆ'], ['Rain', 'ฝน'],
    ['Wind', 'ลม'], ['Snow', 'หิมะ'], ['Rainbow', 'สายรุ้ง'], ['Tree', 'ต้นไม้'], ['Flower', 'ดอกไม้'],
    ['Leaf', 'ใบไม้'], ['Grass', 'หญ้า'], ['River', 'แม่น้ำ'], ['Sea', 'ทะเล'], ['Mountain', 'ภูเขา'],
    ['House', 'บ้าน'], ['School', 'โรงเรียน'], ['Park', 'สวนสาธารณะ'], ['Zoo', 'สวนสัตว์'], ['Shop', 'ร้านค้า'],
    ['Farm', 'ฟาร์ม'], ['Beach', 'ชายหาด'], ['Car', 'รถยนต์'], ['Bus', 'รถบัส'], ['Train', 'รถไฟ'],
    ['Bike', 'จักรยาน'], ['Boat', 'เรือ'], ['Plane', 'เครื่องบิน'], ['Rocket', 'จรวด'], ['Teacher', 'คุณครู'],
    ['Doctor', 'คุณหมอ'], ['Nurse', 'พยาบาล'], ['Police', 'ตำรวจ'], ['Farmer', 'ชาวนา'], ['Chef', 'พ่อครัว'],
  ],
};

function normalizeRows(rows) {
  const seen = new Set();
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length === 0) continue;
    const rawWord = String(row[0] ?? '').trim();
    if (!rawWord) continue;
    if (i === 0 && HEADER_LABELS.has(rawWord.toLowerCase())) continue;
    const key = rawWord.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ word: rawWord, hint: String(row[1] ?? '').trim() });
  }
  return items;
}

export function buildFallbackTabs() {
  const result = {};
  for (const [name, rows] of Object.entries(FALLBACK_TABS)) {
    result[name] = normalizeRows(rows);
  }
  return result;
}

export function extractSpreadsheetId(input) {
  if (!input) return DEFAULT_SPREADSHEET_ID;
  const trimmed = String(input).trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return DEFAULT_SPREADSHEET_ID;
}

async function fetchPublicGoogleSheet(spreadsheetId) {
  const htmlRes = await fetch(
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/htmlview`
  );
  if (!htmlRes.ok) throw new Error(`HTTP ${htmlRes.status}`);
  const html = await htmlRes.text();
  if (html.includes('accounts.google.com/ServiceLogin') || html.includes('Sign in - Google Accounts')) {
    throw new Error('Sheet is private');
  }

  const tabNames = [];
  const regex = /items\.push\(\{name:\s*"([^"]+)"/g;
  let m;
  while ((m = regex.exec(html)) !== null) {
    try {
      tabNames.push(JSON.parse(`"${m[1]}"`));
    } catch {
      tabNames.push(m[1]);
    }
  }
  const namesToTry = tabNames.length > 0 ? tabNames : ['ภาษาไทย', 'English'];
  const tabs = {};

  for (const tabName of namesToTry) {
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(tabName)}`;
    const res = await fetch(url);
    if (!res.ok) continue;
    const text = await res.text();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end === -1) continue;
    const payload = JSON.parse(text.slice(start, end + 1));
    if (payload.status === 'error') continue;
    const rows = (payload?.table?.rows || []).map((r) =>
      (r.c || []).map((cell) => (cell && cell.v != null ? String(cell.v) : ''))
    );
    const items = normalizeRows(rows);
    if (items.length > 0) tabs[tabName] = items;
  }

  if (Object.keys(tabs).length === 0) throw new Error('No readable tabs');
  return tabs;
}

export async function loadVocabularyTabs(customSheetId = null) {
  const spreadsheetId = extractSpreadsheetId(customSheetId);
  try {
    const tabs = await fetchPublicGoogleSheet(spreadsheetId);
    return { spreadsheetId, source: 'google-public', fetchedAt: Date.now(), tabs };
  } catch {
    return {
      spreadsheetId,
      source: 'fallback',
      fetchedAt: Date.now(),
      tabs: buildFallbackTabs(),
    };
  }
}

export async function getCategories(customSheetId = null) {
  const data = await loadVocabularyTabs(customSheetId);
  const sheetTabs = Object.entries(data.tabs).map(([tabName, items]) => ({
    id: `sheet:${tabName}`,
    tabName,
    label: tabName,
    count: items.length,
    ready: items.length >= 75,
  }));
  return {
    spreadsheetId: data.spreadsheetId,
    sheetUrl: `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    source: data.source,
    fetchedAt: data.fetchedAt,
    sheetTabs,
  };
}

export async function sample75WordsFromTab(tabName, customSheetId = null) {
  const data = await loadVocabularyTabs(customSheetId);
  const items = data.tabs[tabName];
  if (!items || items.length === 0) {
    throw new Error(`ไม่พบแท็บ "${tabName}" ใน Google Sheets`);
  }
  if (items.length < 75) {
    throw new Error(`แท็บ "${tabName}" มีคำศัพท์เพียง ${items.length} คำ (ต้องมีอย่างน้อย 75 คำ)`);
  }
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, 75).map((item, idx) => ({
    id: `w_${idx}_${item.word}`,
    label: item.word,
    hint: item.hint || '',
    value: item.word,
  }));
}
