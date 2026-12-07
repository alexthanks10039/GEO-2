// Demo datasets of the Geospatial Index. A plain module (not "use client"), so the Puck config can use them as
// block defaults on the server too.

export type GeoRecord = {
  id: string;
  name: string;
  type: string;
  points: string;
  coverage: string;
  coordinates: string;
  note: string;
  elevation: string;
};

export const defaultGeoRecords: GeoRecord[] = [
  { id: "A-17", name: "Участок A-17", type: "TOPO", points: "1.24M", coverage: "96%", coordinates: "43.2382° N / 76.9456° E", elevation: "+842.12 m", note: "Рельеф, отметки и существующие объекты" },
  { id: "K-04", name: "Карьер K-04", type: "UAV", points: "2.40M", coverage: "99%", coordinates: "43.6154° N / 76.8921° E", elevation: "+618.44 m", note: "Ортофото, поверхность и облако точек" },
  { id: "F-02", name: "Фасад F-02", type: "LIDAR", points: "680K", coverage: "94%", coordinates: "43.2561° N / 76.9378° E", elevation: "+910.07 m", note: "Геометрия фасада для CAD / BIM" },
  { id: "S-09", name: "Площадка S-09", type: "GNSS", points: "840K", coverage: "97%", coordinates: "43.2927° N / 76.8814° E", elevation: "+756.31 m", note: "Контрольные точки и исполнительная съёмка" },
];
