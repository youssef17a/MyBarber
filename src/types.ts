export type UserRole = 'superadmin' | 'barbershop_admin' | 'barber' | 'independent_pro' | 'client';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  avatarUrl?: string | null;
  role: UserRole;
  loyaltyPoints: number;
  preferredCutNotes?: string;
  defaultCity?: string;
  impersonatedBy?: string | null;
  mfaEnabled?: boolean;
}

export interface PaymentRecord {
  id: string;
  booking_id: string | null;
  booking_code?: string | null;
  barbershop_id: string | null;
  barbershop_name?: string | null;
  client_name?: string | null;
  client_email?: string | null;
  type: 'booking' | 'subscription' | string;
  provider: string;
  provider_intent_id?: string | null;
  amount_cents: number;
  platform_fee_cents: number;
  seller_net_cents: number;
  status: 'succeeded' | 'refunded' | 'pending' | string;
  created_at: string;
}

export interface ServiceItem {
  id: string;
  barbershop_id: string | null;
  professional_id: string | null;
  category: string;
  name: string;
  description: string | null;
  duration_minutes: number;
  price_cents: number;
  modality: 'shop' | 'home' | 'both';
  requires_deposit: number;
  deposit_percent: number;
  is_active?: number;
}

export interface BarbershopCard {
  id: string;
  slug: string;
  name: string;
  description: string;
  logo_url: string | null;
  cover_url: string | null;
  phone: string;
  email: string;
  instagram: string | null;
  plan_code: string;
  rating_avg: number;
  rating_count: number;
  primary_branch_id: string | null;
  city: string;
  postal_code: string;
  address_line: string;
  latitude: number;
  longitude: number;
  min_price_cents: number;
  branch_count: number;
  pro_count: number;
  services: ServiceItem[];
}

export interface ProfessionalCard {
  id: string;
  user_id: string;
  slug: string;
  display_name: string;
  avatar_url: string | null;
  bio: string;
  years_experience: number;
  specialties: string[];
  work_mode: 'shop' | 'home' | 'hybrid';
  is_independent: number;
  is_verified: number;
  home_service_enabled: number;
  home_base_city: string;
  home_base_lat: number;
  home_base_lng: number;
  max_radius_km: number;
  travel_fee_cents: number;
  min_advance_minutes: number;
  coverage_zones: string[];
  rating_avg: number;
  rating_count: number;
  completed_services_count: number;
  badges: string[];
  barbershop_id: string | null;
  branch_id?: string | null;
  barbershop_name: string | null;
  barbershop_slug: string | null;
  min_price_cents: number;
  services: ServiceItem[];
  next_slot_label: string | null;
  available_in_window: boolean;
}

export interface PortfolioItem {
  id: string;
  professional_id: string;
  barbershop_id: string | null;
  service_id: string | null;
  media_type: 'image' | 'video';
  category: string;
  title: string;
  description: string | null;
  media_url: string;
  thumbnail_url: string | null;
  is_featured: number;
  views_count: number;
  likes_count: number;
  created_at: string;
  professional_name?: string;
  professional_slug?: string;
  professional_avatar?: string | null;
  barbershop_name?: string | null;
  barbershop_slug?: string | null;
}

export interface BookingRow {
  id: string;
  booking_code: string;
  client_user_id: string;
  client_name: string;
  client_phone: string;
  barbershop_id: string | null;
  barbershop_name: string | null;
  branch_id?: string | null;
  branch_name: string | null;
  professional_id: string;
  professional_name: string;
  professional_slug: string;
  seat_id?: string | null;
  seat_name: string | null;
  service_id: string;
  service_name: string;
  duration_minutes: number;
  modality: 'shop' | 'home';
  source: string;
  status: 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'canceled' | 'no_show' | 'refunded';
  starts_at: string;
  ends_at: string;
  home_address: string | null;
  distance_km: number;
  total_cents: number;
  commission_percent: number;
  platform_fee_cents: number;
  seller_net_cents: number;
  payment_mode: string;
  payment_status: string;
  client_notes: string | null;
  has_review: number;
}

export interface PromotionItem {
  id: string;
  barbershop_id: string | null;
  professional_id: string | null;
  title: string;
  description: string | null;
  discount_percent: number;
  coupon_code: string;
  is_last_minute: number;
  ends_at: string;
}

export interface ReviewItem {
  id: string;
  client_name: string;
  professional_name?: string;
  overall_rating: number;
  quality_rating: number;
  punctuality_rating: number;
  value_rating: number;
  hygiene_rating: number;
  home_comfort_rating: number | null;
  comment: string;
  created_at: string;
}

export interface ChatThread {
  id: string;
  otherUserId: string;
  otherFullName: string;
  otherAvatarUrl: string | null;
  otherRole: UserRole | string;
  contextType: string;
  barbershopId: string | null;
  professionalId: string | null;
  bookingId: string | null;
  contextLabel: string;
  lastMessagePreview: string;
  lastMessageAt: string;
  unreadCount: number;
  isOnline: boolean;
}

export interface ChatMessage {
  id: string;
  thread_id: string;
  sender_user_id: string;
  client_msg_id?: string | null;
  body: string;
  is_read: number;
  read_at?: string | null;
  created_at: string;
  sender_name: string;
  sender_avatar?: string | null;
  sender_role: string;
}

export interface ChatContact {
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  role: string;
  subtitle: string;
  contextType: string;
  barbershopId: string | null;
  professionalId: string | null;
  isOnline: boolean;
}

export interface ChatLaunchTarget {
  targetUserId?: string;
  barbershopId?: string;
  professionalId?: string;
  bookingId?: string;
  contextType?: string;
  contextLabel?: string;
}
