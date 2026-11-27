import { Car, Motorbike, Ship, Truck, CarFront } from "lucide-react";
export function vehicleCategoryIcon(category: string) {
  return (
    (
      {
        moto: Motorbike,
        jetski: Ship,
        passeio: Car,
        camionete: CarFront,
        caminhao: Truck,
      } as Record<string, typeof Car>
    )[category] ?? Car
  );
}
