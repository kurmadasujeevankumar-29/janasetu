export type APDiscom = 'APEPDCL' | 'APCPDCL' | 'APSPDCL';

export type VerificationStatus = 'VERIFIED' | 'UNVERIFIED';

export type JurisdictionLevel = 'village' | 'mandal' | 'municipal' | 'district';

export type SubmissionChannelType = 'portal' | 'email' | 'manual';

export const AP_COMPLAINT_CATEGORIES = [
  'Drainage and sewage',
  'Drinking water supply',
  'Electricity and streetlights',
  'Garbage collection and sanitation',
  'Road damage and potholes',
  'Public health and sanitation',
  'Environmental pollution',
  'Public infrastructure',
  'Rural development',
  'Other civic complaints',
] as const;

export type APComplaintCategory = (typeof AP_COMPLAINT_CATEGORIES)[number];

// Map legacy 6 categories cleanly so existing Firestore records remain 100% compatible
export const LEGACY_TO_AP_CATEGORY: Record<string, APComplaintCategory> = {
  'Garbage accumulation': 'Garbage collection and sanitation',
  'Drainage problems': 'Drainage and sewage',
  'Water leakage': 'Drinking water supply',
  'Electricity interruptions': 'Electricity and streetlights',
  'Damaged streetlights': 'Electricity and streetlights',
  'Road damage': 'Road damage and potholes',
};

export const CATEGORY_DEFAULT_DEPT: Record<APComplaintCategory, string> = {
  'Drainage and sewage': 'Municipal Administration & Urban Development (Drainage Wing)',
  'Drinking water supply': 'Water Supply & Public Health Engineering Department',
  'Electricity and streetlights': 'Power Distribution Utility (DISCOM) & Municipal Electrical Wing',
  'Garbage collection and sanitation': 'Sanitation & Solid Waste Management Department',
  'Road damage and potholes': 'Roads & Buildings / Municipal Engineering Department',
  'Public health and sanitation': 'Public Health & Medical Department (AP)',
  'Environmental pollution': 'Andhra Pradesh Pollution Control Board (APPCB)',
  'Public infrastructure': 'Public Works & Infrastructure Department',
  'Rural development': 'Panchayat Raj & Rural Development Department',
  'Other civic complaints': 'District Collectorate Grievance Cell (AP MeeKosam PGRS)',
};

export const AP_TRACKING_STATUSES = [
  'Draft',
  'Ready for submission',
  'Submitted',
  'Government acknowledgement received',
  'Assigned to department',
  'In progress',
  'Resolved',
  'Rejected',
] as const;

export type APTrackingStatus = (typeof AP_TRACKING_STATUSES)[number];

export interface APDistrictRecord {
  districtCode: string;
  name: string;
  headquarters: string;
  region: 'North Coastal' | 'Coastal' | 'Rayalaseema';
  discom: APDiscom;
  officialPortalUrl: string;
  majorUrbanBody?: string;
  urbanBodyPortalUrl?: string;
  urbanBodyHelpline?: string;
  aliases: string[];
  mandals: string[];
  centroid: { lat: number; lng: number };
  lastVerifiedDate: string;
  verificationStatus: VerificationStatus;
}

export interface OfficialContactRecord {
  id: string;
  districtCode: string; // 'STATE' for state-wide verified portals/utilities
  districtName: string;
  jurisdictionLevel: JurisdictionLevel;
  mandalOrMunicipality: string;
  ward: string;
  department: string;
  categories: APComplaintCategory[];
  officeName: string;
  officerDesignation: string;
  officialEmail: string; // EMPTY unless verified from official source
  officialPhone: string; // EMPTY unless verified from official source
  helpline: string;
  grievancePortalUrl: string;
  submissionMethod: SubmissionChannelType;
  sourceUrl: string;
  lastVerifiedDate: string;
  verificationStatus: VerificationStatus;
  active: boolean;
  notes?: string;
}

export const VERIFIED_PORTAL_ALLOWLIST_HOSTS = [
  'meekosam.ap.gov.in',
  'pgportal.gov.in',
  'cdma.ap.gov.in',
  'www.gvmc.gov.in',
  'gvmc.gov.in',
  'ourvmc.ap.gov.in',
  'gunturcorporation.ap.gov.in',
  'tirupaticorporation.ap.gov.in',
  'kakinada.cdma.ap.gov.in',
  'anantapur.cdma.ap.gov.in',
  'www.apeasternpower.com',
  'apeasternpower.com',
  'www.apcpdcl.in',
  'apcpdcl.in',
  'www.apspdcl.in',
  'apspdcl.in',
  'pcb.ap.gov.in',
  'andhrapradesh.s3waas.gov.in',
];

export const LAST_SOURCE_VERIFIED_DATE = '2026-12-29';

export function isSafeOfficialHttpsUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Complete 26 districts of Andhra Pradesh (post-reorganization) with real
 * official ap.gov.in district portals, accurate DISCOM region mappings
 * (APEPDCL / APCPDCL / APSPDCL), and major urban local bodies.
 * Officer personal names, unverified emails, and unverified numbers are NEVER fabricated.
 */
export const AP_26_DISTRICTS: APDistrictRecord[] = [
  {
    districtCode: 'AP-ASR',
    name: 'Alluri Sitharama Raju',
    headquarters: 'Paderu',
    region: 'North Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://allurisitharamaraju.ap.gov.in/',
    aliases: ['alluri', 'asr', 'paderu', 'araku', 'chintapalli', 'rampachodavaram'],
    mandals: ['Paderu', 'Araku Valley', 'Chintapalli', 'Rampachodavaram', 'Maredumilli'],
    centroid: { lat: 18.081, lng: 82.66 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-AKP',
    name: 'Anakapalli',
    headquarters: 'Anakapalli',
    region: 'North Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://anakapalli.ap.gov.in/',
    aliases: ['anakapalli', 'anakapalle', 'narsipatnam', 'yelamanchili', 'chodavaram'],
    mandals: ['Anakapalli', 'Narsipatnam', 'Yelamanchili', 'Chodavaram', 'Sabbavaram'],
    centroid: { lat: 17.6913, lng: 83.0039 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-ATP',
    name: 'Ananthapuramu',
    headquarters: 'Anantapur',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://ananthapuramu.ap.gov.in/',
    majorUrbanBody: 'Anantapur Municipal Corporation (AMC)',
    urbanBodyPortalUrl: 'https://anantapur.cdma.ap.gov.in/',
    aliases: ['anantapur', 'ananthapuramu', 'ananthapur', 'tadipatri', 'guntakal', 'rayadurg', 'gooty'],
    mandals: ['Anantapur Urban', 'Anantapur Rural', 'Tadipatri', 'Guntakal', 'Gooty', 'Rayadurg'],
    centroid: { lat: 14.6819, lng: 77.6006 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-ANM',
    name: 'Annamayya',
    headquarters: 'Rayachoti',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://annamayya.ap.gov.in/',
    aliases: ['annamayya', 'rayachoti', 'madanapalle', 'rajampet', 'pilera', 'pileru'],
    mandals: ['Rayachoti', 'Madanapalle', 'Rajampet', 'Pileru', 'Railway Koduru'],
    centroid: { lat: 14.058, lng: 78.751 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-BPT',
    name: 'Bapatla',
    headquarters: 'Bapatla',
    region: 'Coastal',
    discom: 'APCPDCL',
    officialPortalUrl: 'https://bapatla.ap.gov.in/',
    aliases: ['bapatla', 'chirala', 'repalle', 'addanki'],
    mandals: ['Bapatla', 'Chirala', 'Repalle', 'Addanki', 'Vemuru'],
    centroid: { lat: 15.9044, lng: 80.4675 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-CTR',
    name: 'Chittoor',
    headquarters: 'Chittoor',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://chittoor.ap.gov.in/',
    aliases: ['chittoor', 'kuppam', 'palamaner', 'nagari', 'punganur'],
    mandals: ['Chittoor Urban', 'Kuppam', 'Palamaner', 'Nagari', 'Punganur'],
    centroid: { lat: 13.2172, lng: 79.1003 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-KNS',
    name: 'Dr. B.R. Ambedkar Konaseema',
    headquarters: 'Amalapuram',
    region: 'Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://konaseema.ap.gov.in/',
    aliases: ['konaseema', 'amalapuram', 'ramachandrapuram', 'ravulapalem', 'mummidivaram', 'razole'],
    mandals: ['Amalapuram', 'Ramachandrapuram', 'Razole', 'Ravulapalem', 'Mummidivaram'],
    centroid: { lat: 16.5787, lng: 82.0061 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-EG',
    name: 'East Godavari',
    headquarters: 'Rajamahendravaram',
    region: 'Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://eastgodavari.ap.gov.in/',
    aliases: ['east godavari', 'rajamahendravaram', 'rajahmundry', 'kovvur', 'nidadavole'],
    mandals: ['Rajamahendravaram Urban', 'Rajamahendravaram Rural', 'Kovvur', 'Nidadavole', 'Rajanagaram'],
    centroid: { lat: 17.0005, lng: 81.804 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-ELR',
    name: 'Eluru',
    headquarters: 'Eluru',
    region: 'Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://eluru.ap.gov.in/',
    aliases: ['eluru', 'jangareddygudem', 'nuzvid', 'kaikaluru'],
    mandals: ['Eluru Urban', 'Jangareddygudem', 'Nuzvid', 'Kaikaluru', 'Denduluru'],
    centroid: { lat: 16.7107, lng: 81.0952 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-GNT',
    name: 'Guntur',
    headquarters: 'Guntur',
    region: 'Coastal',
    discom: 'APCPDCL',
    officialPortalUrl: 'https://guntur.ap.gov.in/',
    majorUrbanBody: 'Guntur Municipal Corporation (GMC)',
    urbanBodyPortalUrl: 'https://gunturcorporation.ap.gov.in/',
    aliases: ['guntur', 'tenali', 'mangalagiri', 'ponnur', 'tadepalle', 'brodipet', 'arundelpet', 'lakshmipuram'],
    mandals: ['Guntur East', 'Guntur West', 'Tenali', 'Mangalagiri', 'Tadepalle', 'Ponnur'],
    centroid: { lat: 16.3067, lng: 80.4365 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-KKD',
    name: 'Kakinada',
    headquarters: 'Kakinada',
    region: 'Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://kakinada.ap.gov.in/',
    majorUrbanBody: 'Kakinada Municipal Corporation (KMC)',
    urbanBodyPortalUrl: 'https://kakinada.cdma.ap.gov.in/',
    aliases: ['kakinada', 'peddapuram', 'samalkot', 'pithapuram', 'tuni', 'sarpavaram', 'bhanugudi'],
    mandals: ['Kakinada Urban', 'Kakinada Rural', 'Peddapuram', 'Samalkot', 'Pithapuram', 'Tuni'],
    centroid: { lat: 16.9891, lng: 82.2475 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-KRS',
    name: 'Krishna',
    headquarters: 'Machilipatnam',
    region: 'Coastal',
    discom: 'APCPDCL',
    officialPortalUrl: 'https://krishna.ap.gov.in/',
    aliases: ['krishna', 'machilipatnam', 'gudivada', 'avanigadda', 'pamarru', 'gannavaram'],
    mandals: ['Machilipatnam', 'Gudivada', 'Avanigadda', 'Pamarru', 'Gannavaram'],
    centroid: { lat: 16.1875, lng: 81.1389 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-KNL',
    name: 'Kurnool',
    headquarters: 'Kurnool',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://kurnool.ap.gov.in/',
    aliases: ['kurnool', 'adoni', 'yemmiganur', 'pattikonda', 'alur'],
    mandals: ['Kurnool Urban', 'Adoni', 'Yemmiganur', 'Pattikonda', 'Alur'],
    centroid: { lat: 15.8281, lng: 78.0373 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-NDL',
    name: 'Nandyal',
    headquarters: 'Nandyal',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://nandyal.ap.gov.in/',
    aliases: ['nandyal', 'dhone', 'allagadda', 'atmakur', 'banaganapalle'],
    mandals: ['Nandyal', 'Dhone', 'Allagadda', 'Atmakur', 'Banaganapalle'],
    centroid: { lat: 15.4777, lng: 78.4836 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-NTR',
    name: 'NTR',
    headquarters: 'Vijayawada',
    region: 'Coastal',
    discom: 'APCPDCL',
    officialPortalUrl: 'https://ntr.ap.gov.in/',
    majorUrbanBody: 'Vijayawada Municipal Corporation (VMC)',
    urbanBodyPortalUrl: 'https://ourvmc.ap.gov.in/',
    aliases: ['ntr', 'vijayawada', 'vmc', 'benz circle', 'patamata', 'auto nagar', 'kanuru', 'mylavaram', 'jaggayyapeta', 'nandigama', 'ibrahimpatnam'],
    mandals: ['Vijayawada Central', 'Vijayawada East', 'Vijayawada West', 'Vijayawada North', 'Ibrahimpatnam', 'Mylavaram', 'Nandigama'],
    centroid: { lat: 16.5062, lng: 80.648 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-PLN',
    name: 'Palnadu',
    headquarters: 'Narasaraopet',
    region: 'Coastal',
    discom: 'APCPDCL',
    officialPortalUrl: 'https://palnadu.ap.gov.in/',
    aliases: ['palnadu', 'narasaraopet', 'chilakaluripet', 'sattenapalle', 'macherla', 'piduguralla'],
    mandals: ['Narasaraopet', 'Chilakaluripet', 'Sattenapalle', 'Macherla', 'Piduguralla'],
    centroid: { lat: 16.2359, lng: 80.049 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-PPM',
    name: 'Parvathipuram Manyam',
    headquarters: 'Parvathipuram',
    region: 'North Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://parvathipurammanyam.ap.gov.in/',
    aliases: ['parvathipuram', 'manyam', 'salur', 'palakonda', 'kurupam'],
    mandals: ['Parvathipuram', 'Salur', 'Palakonda', 'Kurupam', 'Komarada'],
    centroid: { lat: 18.7833, lng: 83.425 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-PRK',
    name: 'Prakasam',
    headquarters: 'Ongole',
    region: 'Coastal',
    discom: 'APCPDCL',
    officialPortalUrl: 'https://prakasam.ap.gov.in/',
    aliases: ['prakasam', 'ongole', 'markapur', 'kandukur', 'giddalur', 'kanigiri'],
    mandals: ['Ongole', 'Markapur', 'Giddalur', 'Kanigiri', 'Darsi'],
    centroid: { lat: 15.5057, lng: 80.0499 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-NLR',
    name: 'Sri Potti Sriramulu Nellore',
    headquarters: 'Nellore',
    region: 'Coastal',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://spsnellore.ap.gov.in/',
    aliases: ['nellore', 'spsr nellore', 'kavali', 'kandukur', 'atmakur nellore', 'buchireddypalem'],
    mandals: ['Nellore Urban', 'Nellore Rural', 'Kavali', 'Buchireddypalem', 'Kovur'],
    centroid: { lat: 14.4426, lng: 79.9865 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-SSS',
    name: 'Sri Sathya Sai',
    headquarters: 'Puttaparthi',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://srisathyasai.ap.gov.in/',
    aliases: ['sri sathya sai', 'puttaparthi', 'hindupur', 'dharmavaram', 'kadiri', 'penukonda'],
    mandals: ['Puttaparthi', 'Hindupur', 'Dharmavaram', 'Kadiri', 'Penukonda'],
    centroid: { lat: 14.1652, lng: 77.8117 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-SKL',
    name: 'Srikakulam',
    headquarters: 'Srikakulam',
    region: 'North Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://srikakulam.ap.gov.in/',
    aliases: ['srikakulam', 'amadalavalasa', 'ichchapuram', 'palasa', 'tekkali', 'narasannapeta'],
    mandals: ['Srikakulam', 'Amadalavalasa', 'Palasa', 'Tekkali', 'Ichchapuram'],
    centroid: { lat: 18.2949, lng: 83.8938 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-TPT',
    name: 'Tirupati',
    headquarters: 'Tirupati',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://tirupati.ap.gov.in/',
    majorUrbanBody: 'Tirupati Municipal Corporation (MCT)',
    urbanBodyPortalUrl: 'https://tirupaticorporation.ap.gov.in/',
    aliases: ['tirupati', 'tirumala', 'srikalahasti', 'gudur', 'sullurpeta', 'renigunta', 'chandragiri', 'naidupeta'],
    mandals: ['Tirupati Urban', 'Tirupati Rural', 'Renigunta', 'Chandragiri', 'Srikalahasti', 'Gudur', 'Sullurpeta'],
    centroid: { lat: 13.6288, lng: 79.4192 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-VSP',
    name: 'Visakhapatnam',
    headquarters: 'Visakhapatnam',
    region: 'North Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://visakhapatnam.ap.gov.in/',
    majorUrbanBody: 'Greater Visakhapatnam Municipal Corporation (GVMC)',
    urbanBodyPortalUrl: 'https://www.gvmc.gov.in/',
    urbanBodyHelpline: '1800-4250-0009',
    aliases: ['visakhapatnam', 'vizag', 'gvmc', 'mvp colony', 'maddilapalem', 'gajuwaka', 'bheemunipatnam', 'bheemili', 'pendurthi', 'seethammadhara', 'dwaraka nagar', 'rushikonda', 'kgh', 'madhurawada', 'main market'],
    mandals: ['Visakhapatnam Urban', 'Seethammadhara', 'Maharanipeta', 'Gajuwaka', 'Bheemunipatnam', 'Pendurthi', 'Anandapuram'],
    centroid: { lat: 17.6868, lng: 83.2185 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-VZM',
    name: 'Vizianagaram',
    headquarters: 'Vizianagaram',
    region: 'North Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://vizianagaram.ap.gov.in/',
    aliases: ['vizianagaram', 'bobbili', 'cheepurupalli', 'rajam', 'gajapathinagaram', 'srungavarapukota'],
    mandals: ['Vizianagaram', 'Bobbili', 'Cheepurupalli', 'Rajam', 'Srungavarapukota'],
    centroid: { lat: 18.1067, lng: 83.3956 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-WG',
    name: 'West Godavari',
    headquarters: 'Bhimavaram',
    region: 'Coastal',
    discom: 'APEPDCL',
    officialPortalUrl: 'https://westgodavari.ap.gov.in/',
    aliases: ['west godavari', 'bhimavaram', 'tanuku', 'tadepalligudem', 'palakollu', 'narasapuram'],
    mandals: ['Bhimavaram', 'Tanuku', 'Tadepalligudem', 'Palakollu', 'Narasapuram'],
    centroid: { lat: 16.5449, lng: 81.5212 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
  {
    districtCode: 'AP-YSR',
    name: 'YSR Kadapa',
    headquarters: 'Kadapa',
    region: 'Rayalaseema',
    discom: 'APSPDCL',
    officialPortalUrl: 'https://kadapa.ap.gov.in/',
    aliases: ['kadapa', 'ysr kadapa', 'ysr', 'proddatur', 'jammalamadugu', 'pulivendula', 'badvel'],
    mandals: ['Kadapa', 'Proddatur', 'Pulivendula', 'Badvel', 'Jammalamadugu'],
    centroid: { lat: 14.4673, lng: 78.8242 },
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
  },
];

/**
 * Verified official statewide & regional utility/municipal channels.
 * All entries strictly cite real verified public government websites/helplines.
 */
export const VERIFIED_OFFICIAL_CONTACTS: OfficialContactRecord[] = [
  {
    id: 'state_meekosam_pgrs',
    districtCode: 'STATE',
    districtName: 'All 26 AP Districts',
    jurisdictionLevel: 'district',
    mandalOrMunicipality: 'Statewide',
    ward: '',
    department: 'District Collectorate Grievance Cell (AP MeeKosam PGRS)',
    categories: [...AP_COMPLAINT_CATEGORIES],
    officeName: 'Andhra Pradesh MeeKosam Public Grievance Redressal System (PGRS)',
    officerDesignation: 'State Grievance Cell / District Collectorate Desk',
    officialEmail: 'helpmeekosam-ap@nic.in',
    officialPhone: '',
    helpline: '1100 / 1902',
    grievancePortalUrl: 'https://meekosam.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://meekosam.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
    notes: 'Primary official AP state grievance portal. Direct API access requires government authorization; citizens can submit directly on the portal.',
  },
  {
    id: 'state_cpgrams',
    districtCode: 'STATE',
    districtName: 'Central / Escalation',
    jurisdictionLevel: 'district',
    mandalOrMunicipality: 'National / AP',
    ward: '',
    department: 'Central Public Grievance Redress and Monitoring System (CPGRAMS)',
    categories: ['Other civic complaints', 'Public infrastructure', 'Environmental pollution'],
    officeName: 'CPGRAMS — Department of Administrative Reforms & Public Grievances',
    officerDesignation: 'Central Grievance Redressal Portal',
    officialEmail: '',
    officialPhone: '',
    helpline: '',
    grievancePortalUrl: 'https://pgportal.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://pgportal.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
    notes: 'For central government ministries/departments operating in Andhra Pradesh or escalated matters.',
  },
  {
    id: 'state_cdma',
    districtCode: 'STATE',
    districtName: 'All AP Municipalities & Corporations',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'Urban Local Bodies (CDMA)',
    ward: '',
    department: 'Municipal Administration & Urban Development (CDMA AP)',
    categories: ['Drainage and sewage', 'Drinking water supply', 'Garbage collection and sanitation', 'Road damage and potholes', 'Public health and sanitation', 'Public infrastructure'],
    officeName: 'Commissioner & Director of Municipal Administration (CDMA), AP',
    officerDesignation: 'Municipal Grievance Desk',
    officialEmail: '',
    officialPhone: '',
    helpline: '1100',
    grievancePortalUrl: 'https://cdma.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://cdma.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'state_appcb',
    districtCode: 'STATE',
    districtName: 'All 26 AP Districts',
    jurisdictionLevel: 'district',
    mandalOrMunicipality: 'Statewide',
    ward: '',
    department: 'Andhra Pradesh Pollution Control Board (APPCB)',
    categories: ['Environmental pollution'],
    officeName: 'Andhra Pradesh Pollution Control Board',
    officerDesignation: 'Environmental Grievance Portal',
    officialEmail: '',
    officialPhone: '',
    helpline: '',
    grievancePortalUrl: 'https://pcb.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://pcb.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'discom_apepdcl',
    districtCode: 'STATE',
    districtName: 'APEPDCL Region (11 North-Coastal & Godavari Districts)',
    jurisdictionLevel: 'district',
    mandalOrMunicipality: 'APEPDCL Service Area',
    ward: '',
    department: 'APEPDCL — Eastern Power Distribution Company of AP Ltd.',
    categories: ['Electricity and streetlights'],
    officeName: 'APEPDCL Corporate Office, Visakhapatnam',
    officerDesignation: 'Customer Care & Fault Redressal Center',
    officialEmail: '',
    officialPhone: '',
    helpline: '1912',
    grievancePortalUrl: 'https://www.apeasternpower.com/',
    submissionMethod: 'portal',
    sourceUrl: 'https://www.apeasternpower.com/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'discom_apcpdcl',
    districtCode: 'STATE',
    districtName: 'APCPDCL Region (Central Coastal Districts)',
    jurisdictionLevel: 'district',
    mandalOrMunicipality: 'APCPDCL Service Area',
    ward: '',
    department: 'APCPDCL — Central Power Distribution Corporation Ltd.',
    categories: ['Electricity and streetlights'],
    officeName: 'APCPDCL Corporate Office, Vijayawada',
    officerDesignation: 'Customer Care & Fault Redressal Center',
    officialEmail: '',
    officialPhone: '',
    helpline: '1912',
    grievancePortalUrl: 'https://www.apcpdcl.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://www.apcpdcl.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'discom_apspdcl',
    districtCode: 'STATE',
    districtName: 'APSPDCL Region (9 Rayalaseema & Southern Districts)',
    jurisdictionLevel: 'district',
    mandalOrMunicipality: 'APSPDCL Service Area',
    ward: '',
    department: 'APSPDCL — Southern Power Distribution Company of AP Ltd.',
    categories: ['Electricity and streetlights'],
    officeName: 'APSPDCL Corporate Office, Tirupati',
    officerDesignation: 'Customer Care & Fault Redressal Center',
    officialEmail: '',
    officialPhone: '',
    helpline: '1912 / 1800-421-55333',
    grievancePortalUrl: 'https://www.apspdcl.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://www.apspdcl.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'ulb_gvmc',
    districtCode: 'AP-VSP',
    districtName: 'Visakhapatnam',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'Greater Visakhapatnam Municipal Corporation (GVMC)',
    ward: '',
    department: 'Greater Visakhapatnam Municipal Corporation (GVMC)',
    categories: ['Drainage and sewage', 'Drinking water supply', 'Garbage collection and sanitation', 'Road damage and potholes', 'Public health and sanitation', 'Public infrastructure'],
    officeName: 'GVMC Central Grievance & Call Center',
    officerDesignation: 'GVMC Civic Grievance Desk',
    officialEmail: '',
    officialPhone: '0891-2762876',
    helpline: '1800-4250-0009',
    grievancePortalUrl: 'https://www.gvmc.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://www.gvmc.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'ulb_vmc',
    districtCode: 'AP-NTR',
    districtName: 'NTR',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'Vijayawada Municipal Corporation (VMC)',
    ward: '',
    department: 'Vijayawada Municipal Corporation (VMC)',
    categories: ['Drainage and sewage', 'Drinking water supply', 'Garbage collection and sanitation', 'Road damage and potholes', 'Public health and sanitation', 'Public infrastructure'],
    officeName: 'Vijayawada Municipal Corporation Civic Portal',
    officerDesignation: 'VMC Grievance Desk',
    officialEmail: '',
    officialPhone: '',
    helpline: '1100',
    grievancePortalUrl: 'https://ourvmc.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://ourvmc.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'ulb_gmc',
    districtCode: 'AP-GNT',
    districtName: 'Guntur',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'Guntur Municipal Corporation (GMC)',
    ward: '',
    department: 'Guntur Municipal Corporation (GMC)',
    categories: ['Drainage and sewage', 'Drinking water supply', 'Garbage collection and sanitation', 'Road damage and potholes', 'Public health and sanitation', 'Public infrastructure'],
    officeName: 'Guntur Municipal Corporation Civic Portal',
    officerDesignation: 'GMC Grievance Desk',
    officialEmail: '',
    officialPhone: '',
    helpline: '1100',
    grievancePortalUrl: 'https://gunturcorporation.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://gunturcorporation.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'ulb_tpt',
    districtCode: 'AP-TPT',
    districtName: 'Tirupati',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'Tirupati Municipal Corporation (MCT)',
    ward: '',
    department: 'Tirupati Municipal Corporation (MCT)',
    categories: ['Drainage and sewage', 'Drinking water supply', 'Garbage collection and sanitation', 'Road damage and potholes', 'Public health and sanitation', 'Public infrastructure'],
    officeName: 'Tirupati Municipal Corporation Civic Portal',
    officerDesignation: 'MCT Grievance Desk',
    officialEmail: '',
    officialPhone: '',
    helpline: '1100',
    grievancePortalUrl: 'https://tirupaticorporation.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://tirupaticorporation.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'ulb_kkd',
    districtCode: 'AP-KKD',
    districtName: 'Kakinada',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'Kakinada Municipal Corporation (KMC)',
    ward: '',
    department: 'Kakinada Municipal Corporation (KMC)',
    categories: ['Drainage and sewage', 'Drinking water supply', 'Garbage collection and sanitation', 'Road damage and potholes', 'Public health and sanitation', 'Public infrastructure'],
    officeName: 'Kakinada Municipal Corporation Civic Portal',
    officerDesignation: 'KMC Grievance Desk',
    officialEmail: '',
    officialPhone: '',
    helpline: '1100',
    grievancePortalUrl: 'https://kakinada.cdma.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://kakinada.cdma.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
  {
    id: 'ulb_atp',
    districtCode: 'AP-ATP',
    districtName: 'Ananthapuramu',
    jurisdictionLevel: 'municipal',
    mandalOrMunicipality: 'Anantapur Municipal Corporation (AMC)',
    ward: '',
    department: 'Anantapur Municipal Corporation (AMC)',
    categories: ['Drainage and sewage', 'Drinking water supply', 'Garbage collection and sanitation', 'Road damage and potholes', 'Public health and sanitation', 'Public infrastructure'],
    officeName: 'Anantapur Municipal Corporation Civic Portal',
    officerDesignation: 'AMC Grievance Desk',
    officialEmail: '',
    officialPhone: '',
    helpline: '1100',
    grievancePortalUrl: 'https://anantapur.cdma.ap.gov.in/',
    submissionMethod: 'portal',
    sourceUrl: 'https://anantapur.cdma.ap.gov.in/',
    lastVerifiedDate: LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: 'VERIFIED',
    active: true,
  },
];

export function normalizeCategory(raw: string): APComplaintCategory {
  if (AP_COMPLAINT_CATEGORIES.includes(raw as APComplaintCategory)) {
    return raw as APComplaintCategory;
  }
  if (LEGACY_TO_AP_CATEGORY[raw]) {
    return LEGACY_TO_AP_CATEGORY[raw];
  }
  const lower = raw.toLowerCase();
  if (/drain|sewage|gutter|manhole|overflow/.test(lower)) return 'Drainage and sewage';
  if (/water|pipe|leak|drinking|tap|tanker/.test(lower)) return 'Drinking water supply';
  if (/electric|power|current|transformer|streetlight|lamp|pole|shock/.test(lower)) return 'Electricity and streetlights';
  if (/garbage|waste|trash|sanit|dustbin|dump/.test(lower)) return 'Garbage collection and sanitation';
  if (/road|pothole|asphalt|highway|footpath|bridge/.test(lower)) return 'Road damage and potholes';
  if (/health|hospital|mosquito|dengue|malaria|clinic|epidemic/.test(lower)) return 'Public health and sanitation';
  if (/pollut|smoke|chemical|air|noise|river|effluent/.test(lower)) return 'Environmental pollution';
  if (/park|building|school|bus\s*stop|infra|toilet/.test(lower)) return 'Public infrastructure';
  if (/village|panchayat|rural|canal|borewell|farm|mgnregs/.test(lower)) return 'Rural development';
  return 'Other civic complaints';
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function detectDistrictByCoordinates(lat: number, lng: number, districts: APDistrictRecord[] = AP_26_DISTRICTS): { district: APDistrictRecord; distanceKm: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // Quick bounding check for Andhra Pradesh / nearby border region
  if (lat < 12.2 || lat > 19.6 || lng < 76.4 || lng > 85.2) return null;
  let best: APDistrictRecord | null = null;
  let bestDist = Infinity;
  for (const d of districts) {
    const dist = haversineKm(lat, lng, d.centroid.lat, d.centroid.lng);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best ? { district: best, distanceKm: Math.round(bestDist * 10) / 10 } : null;
}

export function detectDistrictFromText(
  text: string,
  preferredDistrictCode?: string,
  districts: APDistrictRecord[] = AP_26_DISTRICTS,
): APDistrictRecord | null {
  if (preferredDistrictCode) {
    const exact = districts.find((d) => d.districtCode === preferredDistrictCode);
    if (exact) return exact;
  }
  const lower = text.toLowerCase();
  // Match specific aliases & headquarters first (longest match wins to avoid substring collisions)
  let best: { district: APDistrictRecord; len: number } | null = null;
  for (const d of districts) {
    const candidates = [d.name, d.headquarters, ...d.aliases, ...d.mandals];
    for (const token of candidates) {
      const t = token.toLowerCase().trim();
      if (t.length < 3) continue;
      if (lower.includes(t)) {
        if (!best || t.length > best.len) {
          best = { district: d, len: t.length };
        }
      }
    }
  }
  return best ? best.district : null;
}

export function detectJurisdictionLevel(locationText: string, district: APDistrictRecord | null): JurisdictionLevel {
  const lower = locationText.toLowerCase();
  if (/\b(village|panchayat|gram|thanda|hamlet|colony\s+rural|mandal\s+rural)\b/.test(lower)) return 'village';
  if (/\b(mandal|taluk|tehsil)\b/.test(lower)) return 'mandal';
  if (/\b(ward|gvmc|vmc|gmc|kmc|amc|mct|corporation|municipality|municipal|nagar|colony|street|road|circle|market)\b/.test(lower)) {
    return 'municipal';
  }
  if (district?.majorUrbanBody && lower.includes(district.headquarters.toLowerCase())) {
    return 'municipal';
  }
  return 'district';
}

export interface OfficialRoutingResult {
  districtCode: string;
  districtName: string;
  districtPortalUrl: string;
  jurisdictionLevel: JurisdictionLevel;
  mandalOrMunicipality: string;
  ward: string;
  department: string;
  responsibleOffice: string;
  officerDesignation: string;
  discom: APDiscom | '';
  submissionChannel: SubmissionChannelType;
  portalUrl: string;
  officialEmail: string; // Empty unless VERIFIED & active
  officialPhone: string;
  helpline: string;
  sourceUrl: string;
  lastVerifiedDate: string;
  verificationStatus: VerificationStatus;
  autoForwardEligible: boolean;
  excludedUnverifiedCount: number;
  routingReason: string;
  portalApiStatus: 'API_NOT_AUTHORIZED';
  fallbackPortalUrl: string;
  secondaryChannelUrl: string;
  matchedByGps: boolean;
}

export function resolveOfficialRoute(input: {
  category: string;
  locationText: string;
  districtCode?: string;
  mandal?: string;
  ward?: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  districts?: APDistrictRecord[];
  contacts?: OfficialContactRecord[];
}): OfficialRoutingResult {
  const districts = input.districts && input.districts.length > 0 ? input.districts : AP_26_DISTRICTS;
  const contacts = input.contacts && input.contacts.length > 0 ? input.contacts : VERIFIED_OFFICIAL_CONTACTS;
  const category = normalizeCategory(input.category);

  let district = detectDistrictFromText(input.locationText, input.districtCode, districts);
  let matchedByGps = false;

  if (!district && typeof input.gpsLat === 'number' && typeof input.gpsLng === 'number') {
    const gpsHit = detectDistrictByCoordinates(input.gpsLat, input.gpsLng, districts);
    if (gpsHit) {
      district = gpsHit.district;
      matchedByGps = true;
    }
  }

  const wardMatch = input.ward?.trim() || input.locationText.match(/\bward\s*(?:no\.?|#)?\s*(\d{1,3})\b/i)?.[1] || '';
  const jurisdictionLevel = detectJurisdictionLevel(input.locationText, district);
  const mandalDetected =
    input.mandal?.trim() ||
    district?.mandals.find((m) => input.locationText.toLowerCase().includes(m.toLowerCase())) ||
    (jurisdictionLevel === 'municipal' && district?.majorUrbanBody ? district.majorUrbanBody : district?.headquarters || 'Statewide');

  // Filter strictly: UNVERIFIED or inactive contacts are NEVER allowed for auto-routing/forwarding
  const allDistrictCandidates = contacts.filter(
    (c) => (district ? c.districtCode === district.districtCode : false) && c.categories.includes(category),
  );
  const excludedUnverifiedCount = allDistrictCandidates.filter(
    (c) => c.verificationStatus !== 'VERIFIED' || !c.active,
  ).length;

  const isUsableVerified = (c: OfficialContactRecord) => c.verificationStatus === 'VERIFIED' && c.active === true;

  // 1. Try exact district + ward/mandal verified contact
  let selected: OfficialContactRecord | undefined;
  if (district) {
    if (wardMatch) {
      selected = contacts.find(
        (c) =>
          isUsableVerified(c) &&
          c.districtCode === district!.districtCode &&
          c.categories.includes(category) &&
          c.ward === wardMatch,
      );
    }
    if (!selected) {
      selected = contacts.find(
        (c) =>
          isUsableVerified(c) &&
          c.districtCode === district!.districtCode &&
          c.categories.includes(category) &&
          c.jurisdictionLevel === jurisdictionLevel,
      );
    }
    if (!selected) {
      selected = contacts.find(
        (c) => isUsableVerified(c) && c.districtCode === district!.districtCode && c.categories.includes(category),
      );
    }
  }

  // 2. Electricity routes to verified regional DISCOM (APEPDCL / APCPDCL / APSPDCL)
  if (!selected && category === 'Electricity and streetlights' && district) {
    const discomId =
      district.discom === 'APEPDCL'
        ? 'discom_apepdcl'
        : district.discom === 'APCPDCL'
        ? 'discom_apcpdcl'
        : 'discom_apspdcl';
    selected = contacts.find((c) => isUsableVerified(c) && c.id === discomId);
  }

  // 3. Environmental pollution routes to verified APPCB
  if (!selected && category === 'Environmental pollution') {
    selected = contacts.find((c) => isUsableVerified(c) && c.id === 'state_appcb');
  }

  // 4. Rural development / village-level fallback to MeeKosam PGRS (District Collectorate)
  if (!selected && jurisdictionLevel === 'village') {
    selected = contacts.find((c) => isUsableVerified(c) && c.id === 'state_meekosam_pgrs');
  }

  // 5. Urban civic categories fallback to verified CDMA AP portal
  if (
    !selected &&
    jurisdictionLevel === 'municipal' &&
    [
      'Drainage and sewage',
      'Drinking water supply',
      'Garbage collection and sanitation',
      'Road damage and potholes',
      'Public health and sanitation',
      'Public infrastructure',
    ].includes(category)
  ) {
    selected = contacts.find((c) => isUsableVerified(c) && c.id === 'state_cdma');
  }

  // 6. Universal verified state fallback: AP MeeKosam PGRS
  if (!selected) {
    selected = contacts.find((c) => isUsableVerified(c) && c.id === 'state_meekosam_pgrs') || VERIFIED_OFFICIAL_CONTACTS[0];
  }

  const department = selected.department || CATEGORY_DEFAULT_DEPT[category];
  const canAutoEmail =
    selected.verificationStatus === 'VERIFIED' &&
    selected.active &&
    Boolean(selected.officialEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(selected.officialEmail));

  const routingParts: string[] = [];
  if (district) {
    routingParts.push(`Matched ${district.name} district (${district.districtCode})${matchedByGps ? ' via live GPS coordinates' : ''}.`);
  } else {
    routingParts.push('District not uniquely detected; routed to statewide AP MeeKosam PGRS.');
  }
  if (excludedUnverifiedCount > 0) {
    routingParts.push(`Skipped ${excludedUnverifiedCount} UNVERIFIED/inactive contact(s) for safety.`);
  }
  if (selected.districtCode === 'STATE' && district) {
    routingParts.push(`No direct verified officer email in DB; routed to verified ${selected.officeName}.`);
  } else {
    routingParts.push(`Routed to verified ${selected.officeName}.`);
  }

  return {
    districtCode: district?.districtCode || 'STATE',
    districtName: district?.name || 'Andhra Pradesh (Statewide)',
    districtPortalUrl: district?.officialPortalUrl || 'https://meekosam.ap.gov.in/',
    jurisdictionLevel,
    mandalOrMunicipality: mandalDetected,
    ward: wardMatch,
    department,
    responsibleOffice: selected.officeName,
    officerDesignation: selected.officerDesignation,
    discom: district?.discom || '',
    submissionChannel: canAutoEmail ? 'email' : 'portal',
    portalUrl: isSafeOfficialHttpsUrl(selected.grievancePortalUrl)
      ? selected.grievancePortalUrl
      : 'https://meekosam.ap.gov.in/',
    officialEmail: canAutoEmail ? selected.officialEmail : '',
    officialPhone: selected.verificationStatus === 'VERIFIED' ? selected.officialPhone : '',
    helpline: selected.verificationStatus === 'VERIFIED' ? selected.helpline || '1100' : '1100',
    sourceUrl: selected.sourceUrl || 'https://meekosam.ap.gov.in/',
    lastVerifiedDate: selected.lastVerifiedDate || LAST_SOURCE_VERIFIED_DATE,
    verificationStatus: selected.verificationStatus,
    autoForwardEligible: canAutoEmail,
    excludedUnverifiedCount,
    routingReason: routingParts.join(' '),
    portalApiStatus: 'API_NOT_AUTHORIZED',
    fallbackPortalUrl: 'https://meekosam.ap.gov.in/',
    secondaryChannelUrl: 'https://pgportal.gov.in/',
    matchedByGps,
  };
}

export function buildManualSubmissionPacketText(params: {
  complaintCode: string;
  govRegistrationId?: string;
  createdAtText: string;
  category: string;
  priority: string;
  summary: string;
  rawTranscript: string;
  location: string;
  routing: OfficialRoutingResult;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  evidenceSource?: string;
  evidenceHash?: string;
  recommendedAction?: string;
}): string {
  const lines = [
    '============================================================',
    'JANASETU AI — OFFICIAL PUBLIC GRIEVANCE SUBMISSION PACKET',
    '============================================================',
    `JANASETU Internal ID      : ${params.complaintCode}`,
    `Govt Registration ID      : ${params.govRegistrationId || 'NOT YET REGISTERED (Submit on official portal)'}`,
    `Date & Time               : ${params.createdAtText}`,
    `Complaint Category        : ${params.category}`,
    `Priority                  : ${params.priority}`,
    '------------------------------------------------------------',
    'JURISDICTION & SMART OFFICIAL ROUTING',
    '------------------------------------------------------------',
    `State                     : Andhra Pradesh, India`,
    `District                  : ${params.routing.districtName} (${params.routing.districtCode})`,
    `Jurisdiction Level        : ${params.routing.jurisdictionLevel.toUpperCase()}`,
    `Mandal / Municipality     : ${params.routing.mandalOrMunicipality || 'N/A'}`,
    `Ward                      : ${params.routing.ward || 'Not specified'}`,
    `Responsible Department    : ${params.routing.department}`,
    `Responsible Office        : ${params.routing.responsibleOffice}`,
    `Officer Designation       : ${params.routing.officerDesignation}`,
    `DISCOM Region             : ${params.routing.discom || 'N/A'}`,
    `Contact Verification      : ${params.routing.verificationStatus} (Verified: ${params.routing.lastVerifiedDate})`,
    `Official Helpline         : ${params.routing.helpline || '1100 (AP MeeKosam)'}`,
    `Official Email            : ${params.routing.officialEmail || 'Not published / use official portal'}`,
    `Official Grievance Portal : ${params.routing.portalUrl}`,
    `District Portal           : ${params.routing.districtPortalUrl}`,
    `Central Escalation Portal : https://pgportal.gov.in/`,
    `Source URL                : ${params.routing.sourceUrl}`,
    '------------------------------------------------------------',
    'GRIEVANCE DETAILS',
    '------------------------------------------------------------',
    `Location / Landmark       : ${params.location}`,
    ...(typeof params.gpsLat === 'number' && typeof params.gpsLng === 'number'
      ? [`GPS Coordinates           : ${params.gpsLat.toFixed(6)}, ${params.gpsLng.toFixed(6)} (±${Math.round(params.gpsAccuracy || 0)}m)`]
      : ['GPS Coordinates           : Not captured']),
    `Summary                   : ${params.summary}`,
    `Citizen Statement         : ${params.rawTranscript}`,
    `Recommended Action        : ${params.recommendedAction || 'Department field inspection and resolution.'}`,
    '------------------------------------------------------------',
    'ANTI-FRAUD EVIDENCE VERIFICATION',
    '------------------------------------------------------------',
    `Evidence Source           : ${params.evidenceSource || 'None attached'}`,
    `Photo SHA-256 Digest      : ${params.evidenceHash || 'N/A'}`,
    '------------------------------------------------------------',
    'NOTE: This document is prepared by JANASETU AI for official',
    'submission. A complaint is NOT registered with government',
    'authorities until you receive an official acknowledgement ID',
    'from the respective portal (e.g., MeeKosam PGRS / CPGRAMS).',
    '============================================================',
  ];
  return lines.join('\n');
}
