import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'mechanics' })
@Index('IDX_mechanics_online', ['isOnline'])
export class MechanicProfile {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ type: 'text', insert: false, update: false })
  verification?: string;

  @Column({ name: 'display_name', type: 'varchar', length: 100 })
  displayName!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  bio!: string | null;

  @Column({ name: 'service_types', type: 'text', array: true, default: () => "'{}'" })
  serviceTypes!: string[];

  @Column({ name: 'workshop_address', type: 'varchar', length: 240, nullable: true })
  workshopAddress?: string | null;

  @Column({ name: 'national_id', type: 'varchar', length: 60, nullable: true })
  nationalId?: string | null;

  @Column({ name: 'experience_years', type: 'integer', nullable: true })
  experienceYears?: number | null;

  @Column({ name: 'is_online', type: 'boolean', default: false })
  isOnline!: boolean;

  @Column({
    name: 'current_location',
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
  })
  currentLocation!: object | null;

  @Column({ name: 'location_updated_at', type: 'timestamptz', nullable: true })
  locationUpdatedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
