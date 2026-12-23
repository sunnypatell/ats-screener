import { SKILLS_TAXONOMY, SYNONYM_GROUPS } from '$engine/nlp';

// finds the name in a headline such as "José García, PhD" or "Jane Doe | Toronto, ON".
// the match is replaced across the whole resume, so anything doubtful returns null: losing a
// skill or a job title from the scored text is worse than missing a name.

const CREDENTIAL =
	'(?:ph\\.?\\s?d|ed\\.?d|psy\\.?d|pharm\\.?d|m\\.?d|j\\.?d|dds|dmd|dvm|dnp|mba|mph|msn|bsn|m\\.?sc|b\\.?sc|m\\.?eng|b\\.?eng|ll\\.?[bm]|rn|lpn|np|cpa|cfa|cma|acca|cfp|pmp|cissp|cisa|shrm-s?cp|s?phr|esq|p\\.?\\s?eng|pe|eit|jr|sr|i{2,3}|iv)\\b\\.?';
const PRONOUNS = '(?:she|he|they)\\s*\\/\\s*(?:her|him|them|they)';
const CONTACT = '(?:\\S+@|\\+\\d|\\(?\\d{3}\\)?[\\s.-]?\\d{3}|https?:|www\\.|linkedin|github)';
const SEPARATORS = '|•●▪■◆·∙⋅◦,;(–—';

// what may follow a name on its line. everything before it is the candidate
const BREAK = new RegExp(`[${SEPARATORS}\\t]|\\s-\\s|\\s${PRONOUNS}|\\s${CONTACT}`, 'i');
const NAME_DETAIL = new RegExp(
	`^[\\s${SEPARATORS}-]*(?:$|${CREDENTIAL}|${PRONOUNS}|${CONTACT})`,
	'i'
);
const TRAILING_CREDENTIALS = new RegExp(`(?:\\s+${CREDENTIAL})+$`, 'i');
const HONORIFIC = /^(?:dr|mr|mrs|ms|prof|professor)\.?\s+/i;
// "San Francisco - CA" is a place and "Northwind | Jan 2020 - Present" is an employer
const PLACE_OR_DATES =
	/^\W*[A-Z]{2,3}\b\W*(?:$|[A-Z]?\d|USA?\b|CANADA)|(?<!\d[\s.-]?)\b(?:19|20)\d\d\b/;

const PARTICLE =
	/^(?:de|da|do|dos|das|di|del|della|du|den|der|van|von|bin|binti|ibn|al|el|la|le|ter|y|e)$/;
const NAME_WORD = /^\p{Lu}[\p{L}\p{M}.'’-]*$/u;

// han names have no case or spaces to go by, so they must open with a common surname
const HAN_NAME =
	/^[王李张張刘劉陈陳杨楊黄黃赵趙吴吳周徐孙孫马馬朱胡郭何高林罗羅郑鄭梁谢謝宋唐许許韩韓邓鄧冯馮曹程彭曾肖蕭田董潘袁蔡蒋蔣余杜叶葉魏苏蘇吕呂丁任卢盧姚沈钟鍾姜崔谭譚陆陸范汪廖贾賈夏付方邹鄒熊孟秦邱侯尹薛闫閻段雷陶贺賀顾顧毛郝龚龔邵钱錢严嚴赖賴戴莫汤湯]\s?\p{Script=Han}{1,2}$/u;
const HAN_NOT_NAME = /[州市省县縣员員师師序级級业業中管融问問]/;

const SKILLS = SKILLS_TAXONOMY.flatMap(({ domain, skills }) => [domain, ...skills]);
const SKILL_PHRASES = new Set([...SKILLS, ...SYNONYM_GROUPS.flat()]);
const NOT_NAME_SUFFIX = /(?:tion|sion|ment|ics|logy|ware|ship|ness|istry)s?$/;
// job titles, section headings, skills, employers and places, one word of which rules a name out
const NOT_NAME_WORDS = new Set([
	// "machine", "learning", "supply", "chain" and so on, from the skills the scorer knows
	...SKILLS.filter((s) => s.includes(' ')).flatMap((s) => s.match(/[a-z]{3,}/g) ?? []),
	...`
	abogado about academica academicas academique accountant accountants activities actuary addis
	additional adjuster administrator adviser advisor africa agency agent agile aid airlines
	amazon ambassador america american analyst angaben apache apprentice arbor architect army
	artificial artist assistant associate associates attendant attorney auditor ausbildung
	australia auto aviv awards background bank barista bartender baton beach berufliche bi big
	billing blockchain blood boca bookkeeper british broker bros brothers buenos buy california
	canada canadian candidate cape career caregiver caretaker cashier center centre certified
	chartered chef chief china church cisco city ciudad cleaning clerk cles clinic club coach
	coding college colorado columbia company competences competencias competencies competenze
	comptable computing concepts consultant consultants consulting contact contador contractor
	controller coordinator copywriter core corp council counsellor counselor county coursework
	cover creative credentials crew criminal critical curator cv cyber dados daten datos dc
	delivery dentist depot deputy des desarrollador desenvolvedor designer details developer
	developpeur dhabi directeur director disenador disenadora dispatcher district docker donnees
	drawing driver drupal east ecole economist editing editor educacao educacion educator
	electrical electrician electronic electronico embedded emotional enfermera engenheiro engineer
	engineering enterprises entrepreneur esperienza estimator etudiant europe evangelist examiner
	excel exchange executive experience experiences experiencia experiencias expert expertise
	express facilitator falls fargo fellow fighter finance fluent force foreign foreman forensic
	formacao formacion formazione fort founder freelance freelancer front full game generalist
	geologist gerant gerente global graduate grafico graphic great group habilidades hacker
	handling head health heavy heights helper highlights history hobbies hoja holdings home honors
	honours hospital hotel hr hygienist idiomas inc incorporated india industries infirmiere
	informacoes informatica ingenieria ingeniero ingenieur inspector installer institut institute
	instructor insurance intelligence interes intereses interests interet interets intern
	international internet interpreter investigator island islands istruzione it janeiro janitor
	java javascript jira journalist journeyman junior justice kanban keeper kenntnisse key kingdom
	knowledge kong kuala kubernetes laboral laboratories laborer labs lake lambda langues las
	laufbahn lavorativa lawyer leader lecturer letter librarian licensed licenses life limited
	line links linux llc llp los ltd lumpur machinist marketer master mechanic mechanical medico
	member mental mentor merchandiser mesa mexico midwife motors mountain multi name nanny
	national navy new node north northern nurse nursing obiettivo object objectif objective
	objetivo office officer ontario operator optician oral oriented overview owner palo paralegal
	paramedic parcours partner partners pathologist payroll perfil personal personales personliche
	personnelles pessoais pharma pharmaceuticals pharmacist pharmacy photographer physician
	physicist pilot planner plc plumber police practitioner prep president primary principal
	printing problem producer profesional professional professionale professionnelle
	professionnelles professor proficiencies proficiency profile profissional programmer project
	projects proyectos psychologist puerto python qa quantitative quantum quebec rapids reading
	real realtor recent receptionist recruiter references registered registrar relevant remote
	repair representative researcher resident restaurant resume rica rio roofer sachs saint
	salesforce salesperson salt san santa santo sao sap school schulische scientist scotia
	scripting scrum search secretary selected senior service services skill skills societe solving
	south southern speaking specialist spoken sprachen springs stack staff states statistician
	strengths structural studios stylist summary superintendent superior supervisor support
	surgeon surveyor tableau teacher teaching team teamwork tech technical technician technique
	techniques technologies tecnica tecnicas tecniche tecnico teller temporary tester texas
	therapist thinking time tools toronto trader traders trainee trainer translator truck trust
	tutor typescript ui undergraduate underwriter unit united universidad universidade universitat
	universite university unix upper ux valley vegas ventures verbal veterinarian vice video
	virtual vitae voice volunteer waiter waitress welder western wireless word wordpress work
	worker writer york информация образование опыт резюме
	`
		.trim()
		.split(/\s+/)
]);

// handles: the email and profile addresses in the resume, which usually hold part of the name
export function headlineName(line: string, handles = '', detailsOnly = false): string | null {
	const headline = line.trim().slice(0, 120);
	const cut = headline.search(BREAK);
	const head = (cut < 0 ? headline : headline.slice(0, cut)).trim();
	const rest = headline.slice(head.length);
	const proven = NAME_DETAIL.test(rest);
	if (detailsOnly && !proven) return null;
	// after a comma or bracket it is more often a list: "Machine Learning, Python"
	const unlikely = !proven && (/^\s*[,(]/.test(rest) || PLACE_OR_DATES.test(rest));

	if (HAN_NAME.test(head)) return unlikely || HAN_NOT_NAME.test(head) ? null : head;

	const name = head.replace(HONORIFIC, '').replace(TRAILING_CREDENTIALS, '');
	const words = name.split(/\s+/);
	if (name.length > 50 || words.length > 5) return null;
	if (words.filter((w) => NAME_WORD.test(w)).length < 2) return null;
	if (!words.every((w) => NAME_WORD.test(w) || PARTICLE.test(w))) return null;

	const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
	const isNotName = (w: string) => NOT_NAME_WORDS.has(w) || NOT_NAME_SUFFIX.test(w);
	if (SKILL_PHRASES.has(plain) || plain.split(/[^\p{L}]+/u).some(isNotName)) return null;

	// ascii runs only, since "Müller" writes to both muller@ and mueller@
	const keys = name.toLowerCase().match(/[a-z]{3,}/g);
	// no list knows every title and employer, so a doubtful headline has to match an address
	if (!proven && handles && keys) return keys.some((key) => handles.includes(key)) ? name : null;
	return unlikely ? null : name;
}
