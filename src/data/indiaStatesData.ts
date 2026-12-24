export interface IndiaStateFeature {
  code: string;
  name: string;
  type: 'State' | 'UT';
  helpline: string;
  capital: string;
  center: [number, number]; // [lat, lon]
  polygon: Array<[number, number]>; // [lon, lat] CCW
}

// All 28 States & 8 Union Territories of India (36 total)
// Bundled offline for instant 3D rendering without external APIs
export const INDIA_STATES_DATA: IndiaStateFeature[] = [
  // North & Himalayan
  {
    code: 'LA', name: 'Ladakh', type: 'UT', helpline: '1077', capital: 'Leh',
    center: [34.2, 77.6],
    polygon: [[75.5, 34.0], [76.8, 32.8], [78.9, 32.6], [79.5, 34.0], [78.6, 35.4], [76.9, 35.8], [75.5, 36.2], [75.0, 35.0]],
  },
  {
    code: 'JK', name: 'Jammu & Kashmir', type: 'UT', helpline: '1077', capital: 'Srinagar',
    center: [33.7, 75.0],
    polygon: [[73.6, 34.6], [74.4, 32.6], [75.8, 32.4], [76.7, 33.1], [75.5, 34.1], [75.1, 35.1], [73.9, 35.2]],
  },
  {
    code: 'HP', name: 'Himachal Pradesh', type: 'State', helpline: '1070', capital: 'Shimla',
    center: [31.9, 77.2],
    polygon: [[75.8, 32.3], [76.0, 31.1], [77.6, 30.6], [78.9, 31.4], [78.7, 32.6], [76.9, 32.8]],
  },
  {
    code: 'PB', name: 'Punjab', type: 'State', helpline: '1070', capital: 'Chandigarh',
    center: [31.0, 75.4],
    polygon: [[73.9, 30.0], [75.3, 29.8], [76.8, 30.4], [76.7, 31.1], [75.8, 32.2], [74.7, 32.0], [74.0, 31.0]],
  },
  {
    code: 'CH', name: 'Chandigarh', type: 'UT', helpline: '1077', capital: 'Chandigarh',
    center: [30.73, 76.78],
    polygon: [[76.62, 30.62], [76.94, 30.62], [76.94, 30.86], [76.62, 30.86]],
  },
  {
    code: 'UK', name: 'Uttarakhand', type: 'State', helpline: '1070', capital: 'Dehradun',
    center: [30.1, 79.3],
    polygon: [[77.7, 30.5], [78.0, 29.6], [80.1, 28.9], [81.0, 29.9], [80.2, 30.8], [78.9, 31.3]],
  },
  {
    code: 'HR', name: 'Haryana', type: 'State', helpline: '1070', capital: 'Chandigarh',
    center: [29.1, 76.1],
    polygon: [[74.6, 29.9], [75.0, 28.2], [76.3, 27.9], [77.4, 28.0], [77.6, 30.3], [76.7, 30.4], [75.4, 29.8]],
  },
  {
    code: 'DL', name: 'Delhi', type: 'UT', helpline: '1077', capital: 'New Delhi',
    center: [28.61, 77.21],
    polygon: [[76.92, 28.42], [77.45, 28.42], [77.45, 28.88], [76.92, 28.88]],
  },
  // West & Central
  {
    code: 'RJ', name: 'Rajasthan', type: 'State', helpline: '1070', capital: 'Jaipur',
    center: [26.8, 73.8],
    polygon: [[69.5, 26.8], [70.9, 25.0], [72.9, 24.4], [74.4, 23.3], [76.5, 24.3], [77.6, 26.5], [77.3, 27.8], [75.0, 28.3], [74.5, 29.9], [73.4, 29.9], [71.8, 28.9], [70.2, 27.8]],
  },
  {
    code: 'UP', name: 'Uttar Pradesh', type: 'State', helpline: '1070', capital: 'Lucknow',
    center: [26.9, 80.7],
    polygon: [[77.5, 26.6], [78.4, 25.3], [80.2, 25.0], [82.5, 24.4], [83.5, 24.8], [84.4, 26.0], [83.8, 27.4], [81.2, 28.4], [80.1, 28.9], [77.9, 29.6], [77.4, 28.0]],
  },
  {
    code: 'GJ', name: 'Gujarat', type: 'State', helpline: '1070', capital: 'Gandhinagar',
    center: [22.4, 71.6],
    polygon: [[68.3, 23.7], [69.0, 22.5], [69.1, 21.8], [70.4, 20.8], [71.9, 20.8], [72.8, 20.3], [73.7, 20.9], [74.3, 22.1], [74.2, 23.3], [72.9, 24.4], [70.9, 24.7], [69.2, 24.4]],
  },
  {
    code: 'DN', name: 'Dadra & Nagar Haveli and Daman & Diu', type: 'UT', helpline: '1077', capital: 'Daman',
    center: [20.4, 72.9],
    polygon: [[72.72, 20.12], [73.18, 20.12], [73.18, 20.52], [72.72, 20.52]],
  },
  {
    code: 'MP', name: 'Madhya Pradesh', type: 'State', helpline: '1070', capital: 'Bhopal',
    center: [23.3, 78.3],
    polygon: [[74.4, 22.1], [74.9, 21.4], [77.1, 21.4], [79.8, 21.3], [81.3, 22.5], [82.7, 24.1], [80.3, 24.9], [78.4, 25.3], [77.5, 26.5], [76.5, 24.4], [74.3, 23.3]],
  },
  // East
  {
    code: 'BR', name: 'Bihar', type: 'State', helpline: '1070', capital: 'Patna',
    center: [25.6, 85.8],
    polygon: [[83.4, 24.9], [85.6, 24.4], [87.8, 24.9], [88.0, 26.4], [85.2, 26.7], [83.9, 27.2], [84.3, 25.9]],
  },
  {
    code: 'JH', name: 'Jharkhand', type: 'State', helpline: '1070', capital: 'Ranchi',
    center: [23.6, 85.4],
    polygon: [[83.3, 22.3], [85.6, 22.0], [87.0, 22.5], [87.8, 24.8], [85.6, 24.3], [83.4, 24.7], [82.8, 23.9]],
  },
  {
    code: 'WB', name: 'West Bengal', type: 'State', helpline: '1070', capital: 'Kolkata',
    center: [22.9, 87.9],
    polygon: [[86.0, 21.7], [88.3, 21.7], [89.0, 22.2], [88.7, 23.6], [88.2, 24.5], [88.9, 25.4], [89.8, 26.1], [89.7, 26.8], [88.1, 26.5], [87.8, 24.8], [86.9, 22.5]],
  },
  {
    code: 'SK', name: 'Sikkim', type: 'State', helpline: '1070', capital: 'Gangtok',
    center: [27.5, 88.5],
    polygon: [[88.02, 27.1], [88.92, 27.1], [88.92, 28.05], [88.02, 28.05]],
  },
  {
    code: 'OD', name: 'Odisha', type: 'State', helpline: '1070', capital: 'Bhubaneswar',
    center: [20.4, 84.6],
    polygon: [[81.4, 18.0], [82.9, 18.3], [84.8, 19.2], [86.3, 20.1], [87.3, 21.4], [85.7, 22.0], [83.4, 22.1], [82.4, 20.4], [81.6, 18.9]],
  },
  {
    code: 'CG', name: 'Chhattisgarh', type: 'State', helpline: '1070', capital: 'Raipur',
    center: [21.3, 81.9],
    polygon: [[80.4, 18.1], [81.4, 18.1], [82.3, 20.4], [83.4, 22.1], [83.0, 23.9], [81.3, 22.5], [80.0, 21.2], [80.2, 19.4]],
  },
  // South
  {
    code: 'MH', name: 'Maharashtra', type: 'State', helpline: '1070', capital: 'Mumbai',
    center: [19.4, 75.8],
    polygon: [[72.8, 20.1], [73.2, 16.0], [74.4, 15.8], [76.2, 17.3], [77.8, 18.6], [79.9, 19.2], [80.1, 21.2], [77.0, 21.4], [74.8, 21.4], [73.7, 20.9]],
  },
  {
    code: 'GA', name: 'Goa', type: 'State', helpline: '1070', capital: 'Panaji',
    center: [15.35, 74.05],
    polygon: [[73.68, 14.9], [74.32, 14.9], [74.32, 15.78], [73.68, 15.78]],
  },
  {
    code: 'TS', name: 'Telangana', type: 'State', helpline: '1070', capital: 'Hyderabad',
    center: [17.8, 79.1],
    polygon: [[77.2, 16.1], [79.6, 16.1], [81.2, 17.5], [80.3, 18.8], [79.6, 19.4], [77.9, 18.7], [77.1, 17.4]],
  },
  {
    code: 'AP', name: 'Andhra Pradesh', type: 'State', helpline: '1070', capital: 'Amaravati',
    center: [15.8, 79.8],
    polygon: [[77.0, 14.0], [78.5, 13.0], [80.1, 13.7], [80.3, 14.8], [81.2, 15.9], [82.4, 16.9], [84.3, 18.6], [83.0, 18.3], [81.1, 17.5], [79.5, 16.1], [77.2, 16.0]],
  },
  {
    code: 'KA', name: 'Karnataka', type: 'State', helpline: '1070', capital: 'Bengaluru',
    center: [14.7, 75.8],
    polygon: [[74.1, 14.8], [74.9, 12.1], [76.5, 11.7], [77.8, 12.3], [78.3, 13.2], [77.0, 14.0], [77.2, 16.1], [76.1, 17.3], [74.4, 15.8]],
  },
  {
    code: 'KL', name: 'Kerala', type: 'State', helpline: '1070', capital: 'Thiruvananthapuram',
    center: [10.4, 76.4],
    polygon: [[74.9, 12.1], [75.8, 11.3], [76.5, 9.5], [77.4, 8.2], [77.5, 9.8], [76.7, 11.4], [75.9, 12.6]],
  },
  {
    code: 'TN', name: 'Tamil Nadu', type: 'State', helpline: '1070', capital: 'Chennai',
    center: [10.9, 78.6],
    polygon: [[77.5, 8.2], [78.3, 8.8], [79.4, 9.8], [80.1, 11.2], [80.3, 13.3], [78.4, 13.1], [77.8, 12.3], [76.6, 11.6], [77.5, 9.8]],
  },
  {
    code: 'PY', name: 'Puducherry', type: 'UT', helpline: '1077', capital: 'Puducherry',
    center: [11.94, 79.83],
    polygon: [[79.62, 11.72], [80.05, 11.72], [80.05, 12.15], [79.62, 12.15]],
  },
  {
    code: 'LD', name: 'Lakshadweep', type: 'UT', helpline: '1077', capital: 'Kavaratti',
    center: [10.57, 72.64],
    polygon: [[72.2, 10.2], [73.0, 10.2], [73.0, 11.0], [72.2, 11.0]],
  },
  // North-East
  {
    code: 'AS', name: 'Assam', type: 'State', helpline: '1070', capital: 'Dispur',
    center: [26.2, 92.8],
    polygon: [[89.8, 26.1], [90.2, 26.8], [92.1, 26.9], [94.8, 27.3], [95.9, 27.6], [95.3, 26.4], [93.5, 25.8], [92.6, 24.4], [92.0, 25.4], [90.6, 25.8]],
  },
  {
    code: 'AR', name: 'Arunachal Pradesh', type: 'State', helpline: '1070', capital: 'Itanagar',
    center: [28.0, 94.7],
    polygon: [[91.6, 27.0], [92.2, 27.9], [94.4, 29.0], [96.2, 28.9], [97.3, 28.0], [96.0, 27.3], [94.4, 27.1], [92.2, 26.9]],
  },
  {
    code: 'ML', name: 'Meghalaya', type: 'State', helpline: '1070', capital: 'Shillong',
    center: [25.5, 91.3],
    polygon: [[90.0, 25.2], [92.3, 25.2], [92.3, 25.9], [90.0, 25.9]],
  },
  {
    code: 'NL', name: 'Nagaland', type: 'State', helpline: '1070', capital: 'Kohima',
    center: [26.1, 94.5],
    polygon: [[93.6, 25.6], [94.9, 25.6], [95.3, 26.9], [94.1, 26.9]],
  },
  {
    code: 'MN', name: 'Manipur', type: 'State', helpline: '1070', capital: 'Imphal',
    center: [24.7, 93.9],
    polygon: [[93.1, 23.9], [94.5, 23.9], [94.8, 25.5], [93.5, 25.5]],
  },
  {
    code: 'MZ', name: 'Mizoram', type: 'State', helpline: '1070', capital: 'Aizawl',
    center: [23.2, 92.8],
    polygon: [[92.2, 22.1], [93.3, 22.1], [93.4, 24.3], [92.3, 24.3]],
  },
  {
    code: 'TR', name: 'Tripura', type: 'State', helpline: '1070', capital: 'Agartala',
    center: [23.7, 91.6],
    polygon: [[91.1, 22.9], [92.2, 22.9], [92.2, 24.5], [91.1, 24.5]],
  },
  {
    code: 'AN', name: 'Andaman & Nicobar Islands', type: 'UT', helpline: '1077', capital: 'Sri Vijaya Puram',
    center: [11.67, 92.73],
    polygon: [[92.3, 10.6], [93.1, 10.6], [93.2, 13.4], [92.4, 13.4]],
  },
];

export const STATE_NAME_ALIAS: Record<string, string> = {
  'jammu and kashmir': 'JK',
  'andaman and nicobar islands': 'AN',
  'dadra and nagar haveli': 'DN',
  'daman and diu': 'DN',
  'orissa': 'OD',
  'pondicherry': 'PY',
  'nct of delhi': 'DL',
};

export function findStateFeatureByName(name?: string | null): IndiaStateFeature | undefined {
  if (!name) return undefined;
  const lower = name.trim().toLowerCase();
  const alias = STATE_NAME_ALIAS[lower];
  if (alias) return INDIA_STATES_DATA.find((s) => s.code === alias);
  return INDIA_STATES_DATA.find(
    (s) => s.name.toLowerCase() === lower || s.code.toLowerCase() === lower
  );
}
