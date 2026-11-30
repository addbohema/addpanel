import type { Timestamp } from 'firebase/firestore';

export type FuelType = 'diesel' | 'benzyna' | 'hybryda' | 'elektryczny' | 'lpg';
export type VehicleBodyType = 'auto' | 'sedan' | 'kombi' | 'suv' | 'hatchback' | 'van';
export type VehicleStatus = 'active' | 'service' | 'archived';
export type ServiceCategory = 'oil' | 'inspection' | 'insurance' | 'repair';
export type ReminderType = 'oil' | 'inspection' | 'insurance';
export type ReminderChannel = 'email' | 'push';
export type DeliveryStatus = 'sent' | 'delivered' | 'preview_logged' | 'failed';
export type UrgencyLevel = 'overdue' | 'warning' | 'ok';

export interface UserProfile {
  ownerId: string;
  email: string;
  displayName: string;
  defaultReminderEmail: string;
  defaultDaysBefore: number;
  emailEnabled: boolean;
  pushEnabled: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Vehicle {
  id: string;
  ownerId: string;
  plateNumber: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  fuelType: FuelType;
  color?: string;
  bodyType?: VehicleBodyType;
  driverName: string;
  driverEmail: string;
  department: string;
  currentMileage: number;

  // Wymiana oleju
  oilLastDate: string;
  oilNextDate: string;
  oilLastMileage: number;
  oilIntervalKm: number;
  oilNextMileage: number;

  // Przegląd techniczny
  inspectionLastDate: string;
  inspectionNextDate: string;
  inspectionStation: string;

  // Ubezpieczenie OC/AC
  insuranceProvider: string;
  insurancePolicyNumber: string;
  insuranceScope: string;
  insuranceStartDate: string;
  insuranceNextDate: string;
  insuranceCostPln: number;

  // Przypomnienia dla pojazdu
  emailReminderEnabled: boolean;
  pushReminderEnabled: boolean;
  reminderDaysBefore: number;
  oilReminderKmBefore: number;
  additionalNotifyEmail: string;

  status: VehicleStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type VehicleFormData = Omit<Vehicle, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;

export interface ServiceLog {
  id: string;
  ownerId: string;
  vehicleId: string;
  category: ServiceCategory;
  date: string;
  mileage: number;
  costPln: number;
  provider: string;
  description: string;
  createdAt?: Timestamp;
}

export interface ReminderDispatch {
  id: string;
  ownerId: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleLabel: string;
  reminderType: ReminderType;
  channel: ReminderChannel;
  recipient: string;
  subject: string;
  message: string;
  dueDate: string;
  deliveryStatus: DeliveryStatus;
  createdAt?: Timestamp;
}

export interface DeadlineEvaluation {
  type: ReminderType;
  label: string;
  dueDate: string;
  daysRemaining: number;
  kmRemaining?: number;
  urgency: UrgencyLevel;
  summaryText: string;
}

export interface FleetDeadlineItem extends DeadlineEvaluation {
  vehicle: Vehicle;
}

export interface NotificationServerConfig {
  smtpConfigured: boolean;
  smtpHost: string | null;
  smtpFrom: string;
  vapidPublicKey: string;
  activePushSubscriptions: number;
}
