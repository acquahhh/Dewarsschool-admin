export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      attendance: {
        Row: {
          created_at: string
          date: string
          id: string
          notes: string | null
          recorded_by: string | null
          status: Database["public"]["Enums"]["attendance_status_t"]
          student_id: string | null
          teacher_id: string | null
        }
        Insert: {
          created_at?: string
          date?: string
          id?: string
          notes?: string | null
          recorded_by?: string | null
          status: Database["public"]["Enums"]["attendance_status_t"]
          student_id?: string | null
          teacher_id?: string | null
        }
        Update: {
          created_at?: string
          date?: string
          id?: string
          notes?: string | null
          recorded_by?: string | null
          status?: Database["public"]["Enums"]["attendance_status_t"]
          student_id?: string | null
          teacher_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      bills: {
        Row: {
          academic_year: string | null
          amount: number
          amount_paid: number
          bill_type: Database["public"]["Enums"]["bill_type_t"]
          created_at: string
          description: string | null
          due_date: string
          id: string
          paid_at: string | null
          status: Database["public"]["Enums"]["bill_status_t"]
          student_id: string
          trimester: string | null
        }
        Insert: {
          academic_year?: string | null
          amount: number
          amount_paid?: number
          bill_type: Database["public"]["Enums"]["bill_type_t"]
          created_at?: string
          description?: string | null
          due_date: string
          id?: string
          paid_at?: string | null
          status?: Database["public"]["Enums"]["bill_status_t"]
          student_id: string
          trimester?: string | null
        }
        Update: {
          academic_year?: string | null
          amount?: number
          amount_paid?: number
          bill_type?: Database["public"]["Enums"]["bill_type_t"]
          created_at?: string
          description?: string | null
          due_date?: string
          id?: string
          paid_at?: string | null
          status?: Database["public"]["Enums"]["bill_status_t"]
          student_id?: string
          trimester?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bills_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      class_enrollments: {
        Row: {
          academic_year: string
          class_id: string
          class_name: string | null
          id: string
          joined_on: string
          left_on: string | null
          outcome: string | null
          student_code: string | null
          student_id: string
          student_name: string | null
        }
        Insert: {
          academic_year: string
          class_id: string
          class_name?: string | null
          id?: string
          joined_on?: string
          left_on?: string | null
          outcome?: string | null
          student_code?: string | null
          student_id: string
          student_name?: string | null
        }
        Update: {
          academic_year?: string
          class_id?: string
          class_name?: string | null
          id?: string
          joined_on?: string
          left_on?: string | null
          outcome?: string | null
          student_code?: string | null
          student_id?: string
          student_name?: string | null
        }
        Relationships: []
      }
      class_teacher_history: {
        Row: {
          academic_year: string
          class_id: string
          class_name: string | null
          from_on: string
          id: string
          subject_id: string
          subject_name: string | null
          teacher_id: string
          teacher_name: string | null
          to_on: string | null
        }
        Insert: {
          academic_year: string
          class_id: string
          class_name?: string | null
          from_on?: string
          id?: string
          subject_id: string
          subject_name?: string | null
          teacher_id: string
          teacher_name?: string | null
          to_on?: string | null
        }
        Update: {
          academic_year?: string
          class_id?: string
          class_name?: string | null
          from_on?: string
          id?: string
          subject_id?: string
          subject_name?: string | null
          teacher_id?: string
          teacher_name?: string | null
          to_on?: string | null
        }
        Relationships: []
      }
      classes: {
        Row: {
          created_at: string
          grade_level: string | null
          homeroom_teacher_id: string | null
          id: string
          is_active: boolean
          name: string
        }
        Insert: {
          created_at?: string
          grade_level?: string | null
          homeroom_teacher_id?: string | null
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          created_at?: string
          grade_level?: string | null
          homeroom_teacher_id?: string | null
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "classes_homeroom_fkey"
            columns: ["homeroom_teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      letters: {
        Row: {
          content: string
          created_at: string
          created_by: string | null
          id: string
          letter_type: Database["public"]["Enums"]["letter_type_t"]
          recipient_id: string | null
          recipient_name: string
          subject: string | null
          teacher_id: string | null
          letter_date: string | null
          details: Json | null
          emailed_to: string | null
          emailed_at: string | null
          email_error: string | null
          portal_at: string | null
          read_at: string | null
        }
        Insert: {
          content: string
          created_at?: string
          created_by?: string | null
          id?: string
          letter_type: Database["public"]["Enums"]["letter_type_t"]
          recipient_id?: string | null
          recipient_name: string
          subject?: string | null
          teacher_id?: string | null
          letter_date?: string | null
          details?: Json | null
          emailed_to?: string | null
          emailed_at?: string | null
          email_error?: string | null
          portal_at?: string | null
          read_at?: string | null
        }
        Update: {
          content?: string
          created_at?: string
          created_by?: string | null
          id?: string
          letter_type?: Database["public"]["Enums"]["letter_type_t"]
          recipient_id?: string | null
          recipient_name?: string
          subject?: string | null
          teacher_id?: string | null
          letter_date?: string | null
          details?: Json | null
          emailed_to?: string | null
          emailed_at?: string | null
          email_error?: string | null
          portal_at?: string | null
          read_at?: string | null
        }
        Relationships: []
      }
      messages: {
        Row: {
          body: string
          created_at: string
          id: string
          read_at: string | null
          recipient_id: string | null
          sender_id: string
          subject: string | null
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id?: string | null
          sender_id: string
          subject?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id?: string | null
          sender_id?: string
          subject?: string | null
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          bill_id: string | null
          id: string
          method: Database["public"]["Enums"]["payment_method_t"]
          paid_at: string
          receipt_no: string
          recorded_by: string | null
          reference: string | null
          student_id: string
        }
        Insert: {
          amount: number
          bill_id?: string | null
          id?: string
          method: Database["public"]["Enums"]["payment_method_t"]
          paid_at?: string
          receipt_no?: string
          recorded_by?: string | null
          reference?: string | null
          student_id: string
        }
        Update: {
          amount?: number
          bill_id?: string | null
          id?: string
          method?: Database["public"]["Enums"]["payment_method_t"]
          paid_at?: string
          receipt_no?: string
          recorded_by?: string | null
          reference?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          full_name: string | null
          id: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      result_deliveries: {
        Row: {
          channel: string
          created_at: string
          created_by: string | null
          error: string | null
          id: string
          recipient: string
          release_id: string
          status: string
        }
        Insert: {
          channel: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          recipient: string
          release_id: string
          status: string
        }
        Update: {
          channel?: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          recipient?: string
          release_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "result_deliveries_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "result_releases"
            referencedColumns: ["id"]
          },
        ]
      }
      report_card_archive: {
        Row: {
          academic_year: string
          archived_at: string
          class_id: string | null
          class_name: string | null
          data: Json
          id: string
          student_code: string | null
          student_id: string
          student_name: string
          trimester: string
          reverted_at: string | null
          revert_note: string | null
        }
        Insert: {
          academic_year: string
          archived_at?: string
          class_id?: string | null
          class_name?: string | null
          data: Json
          id?: string
          student_code?: string | null
          student_id: string
          student_name: string
          trimester: string
          reverted_at?: string | null
          revert_note?: string | null
        }
        Update: {
          academic_year?: string
          archived_at?: string
          class_id?: string | null
          class_name?: string | null
          data?: Json
          id?: string
          student_code?: string | null
          student_id?: string
          student_name?: string
          trimester?: string
          reverted_at?: string | null
          revert_note?: string | null
        }
        Relationships: []
      }
      result_reviews: {
        Row: {
          academic_year: string
          class_id: string
          decision: string | null
          id: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          subject_id: string
          submitted_at: string | null
          submitted_by: string | null
          teacher_note: string | null
          trimester: string
        }
        Insert: {
          academic_year: string
          class_id: string
          decision?: string | null
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          subject_id: string
          submitted_at?: string | null
          submitted_by?: string | null
          teacher_note?: string | null
          trimester: string
        }
        Update: {
          academic_year?: string
          class_id?: string
          decision?: string | null
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          subject_id?: string
          submitted_at?: string | null
          submitted_by?: string | null
          teacher_note?: string | null
          trimester?: string
        }
        Relationships: []
      }
      result_releases: {
        Row: {
          academic_year: string
          created_at: string
          created_by: string | null
          id: string
          student_id: string
          token: string
          trimester: string
        }
        Insert: {
          academic_year: string
          created_at?: string
          created_by?: string | null
          id?: string
          student_id: string
          token?: string
          trimester: string
        }
        Update: {
          academic_year?: string
          created_at?: string
          created_by?: string | null
          id?: string
          student_id?: string
          token?: string
          trimester?: string
        }
        Relationships: [
          {
            foreignKeyName: "result_releases_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      results: {
        Row: {
          academic_year: string
          approved_at: string | null
          approved_by: string | null
          class_assessment: number | null
          class_id: string | null
          created_at: string
          exam_score: number | null
          grade: string | null
          id: string
          position: number | null
          principal_remarks: string | null
          status: string
          student_id: string
          subject_id: string
          submitted_at: string | null
          teacher_id: string | null
          teacher_remarks: string | null
          total_score: number | null
          trimester: string
          updated_at: string
        }
        Insert: {
          academic_year: string
          approved_at?: string | null
          approved_by?: string | null
          class_assessment?: number | null
          class_id?: string | null
          created_at?: string
          exam_score?: number | null
          grade?: string | null
          id?: string
          position?: number | null
          principal_remarks?: string | null
          status?: string
          student_id: string
          subject_id: string
          submitted_at?: string | null
          teacher_id?: string | null
          teacher_remarks?: string | null
          trimester: string
          updated_at?: string
        }
        Update: {
          academic_year?: string
          approved_at?: string | null
          approved_by?: string | null
          class_assessment?: number | null
          class_id?: string | null
          created_at?: string
          exam_score?: number | null
          grade?: string | null
          id?: string
          position?: number | null
          principal_remarks?: string | null
          status?: string
          student_id?: string
          subject_id?: string
          submitted_at?: string | null
          teacher_id?: string | null
          teacher_remarks?: string | null
          trimester?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "results_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_changes: {
        Row: {
          changed_by: string | null
          created_at: string
          effective_date: string
          id: string
          new_salary: number | null
          old_salary: number | null
          reason: string | null
          teacher_id: string
        }
        Insert: {
          changed_by?: string | null
          created_at?: string
          effective_date?: string
          id?: string
          new_salary?: number | null
          old_salary?: number | null
          reason?: string | null
          teacher_id: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          effective_date?: string
          id?: string
          new_salary?: number | null
          old_salary?: number | null
          reason?: string | null
          teacher_id?: string
        }
        Relationships: []
      }
      students: {
        Row: {
          address: string | null
          admission_date: string
          behavior_notes: string | null
          created_at: string
          current_class_id: string | null
          date_of_birth: string | null
          documents: Json | null
          emergency_contact: string | null
          full_name: string
          gender: Database["public"]["Enums"]["gender_t"] | null
          id: string
          meal_plan: boolean
          medical_info: string | null
          nationality: string | null
          parent_email: string | null
          parent_name: string | null
          parent_phone: string | null
          parent_whatsapp: string | null
          photo_url: string | null
          previous_class_id: string | null
          promotion_history: Json | null
          status: Database["public"]["Enums"]["student_status_t"]
          student_id: string
          tuition_status: Database["public"]["Enums"]["bill_status_t"]
          updated_at: string
          user_id: string | null
          graduation_year: string | null
          graduated_on: string | null
        }
        Insert: {
          address?: string | null
          admission_date?: string
          behavior_notes?: string | null
          created_at?: string
          current_class_id?: string | null
          date_of_birth?: string | null
          documents?: Json | null
          emergency_contact?: string | null
          full_name: string
          gender?: Database["public"]["Enums"]["gender_t"] | null
          id?: string
          meal_plan?: boolean
          medical_info?: string | null
          nationality?: string | null
          parent_email?: string | null
          parent_name?: string | null
          parent_phone?: string | null
          parent_whatsapp?: string | null
          photo_url?: string | null
          previous_class_id?: string | null
          promotion_history?: Json | null
          status?: Database["public"]["Enums"]["student_status_t"]
          student_id: string
          tuition_status?: Database["public"]["Enums"]["bill_status_t"]
          updated_at?: string
          user_id?: string | null
          graduation_year?: string | null
          graduated_on?: string | null
        }
        Update: {
          address?: string | null
          admission_date?: string
          behavior_notes?: string | null
          created_at?: string
          current_class_id?: string | null
          date_of_birth?: string | null
          documents?: Json | null
          emergency_contact?: string | null
          full_name?: string
          gender?: Database["public"]["Enums"]["gender_t"] | null
          id?: string
          meal_plan?: boolean
          medical_info?: string | null
          nationality?: string | null
          parent_email?: string | null
          parent_name?: string | null
          parent_phone?: string | null
          parent_whatsapp?: string | null
          photo_url?: string | null
          previous_class_id?: string | null
          promotion_history?: Json | null
          status?: Database["public"]["Enums"]["student_status_t"]
          student_id?: string
          tuition_status?: Database["public"]["Enums"]["bill_status_t"]
          updated_at?: string
          user_id?: string | null
          graduation_year?: string | null
          graduated_on?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "students_current_class_id_fkey"
            columns: ["current_class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_previous_class_id_fkey"
            columns: ["previous_class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      subjects: {
        Row: {
          code: string | null
          created_at: string
          id: string
          name: string
        }
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      teacher_assignments: {
        Row: {
          class_id: string
          created_at: string
          id: string
          subject_id: string
          teacher_id: string
        }
        Insert: {
          class_id: string
          created_at?: string
          id?: string
          subject_id: string
          teacher_id: string
        }
        Update: {
          class_id?: string
          created_at?: string
          id?: string
          subject_id?: string
          teacher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacher_assignments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_assignments_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacher_assignments_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      teachers: {
        Row: {
          created_at: string
          department: string | null
          email: string | null
          employee_id: string
          employment_date: string | null
          full_name: string
          gender: Database["public"]["Enums"]["gender_t"] | null
          id: string
          phone: string | null
          photo_url: string | null
          qualification: string | null
          salary: number | null
          status: Database["public"]["Enums"]["staff_status_t"]
          updated_at: string
          user_id: string | null
          position: string | null
          address: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          emergency_contact_relation: string | null
          contract_type: string | null
          contract_start: string | null
          contract_end: string | null
          left_on: string | null
        }
        Insert: {
          created_at?: string
          department?: string | null
          email?: string | null
          employee_id: string
          employment_date?: string | null
          full_name: string
          gender?: Database["public"]["Enums"]["gender_t"] | null
          id?: string
          phone?: string | null
          photo_url?: string | null
          qualification?: string | null
          salary?: number | null
          status?: Database["public"]["Enums"]["staff_status_t"]
          updated_at?: string
          user_id?: string | null
          position?: string | null
          address?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          emergency_contact_relation?: string | null
          contract_type?: string | null
          contract_start?: string | null
          contract_end?: string | null
          left_on?: string | null
        }
        Update: {
          created_at?: string
          department?: string | null
          email?: string | null
          employee_id?: string
          employment_date?: string | null
          full_name?: string
          gender?: Database["public"]["Enums"]["gender_t"] | null
          id?: string
          phone?: string | null
          photo_url?: string | null
          qualification?: string | null
          salary?: number | null
          status?: Database["public"]["Enums"]["staff_status_t"]
          updated_at?: string
          user_id?: string | null
          position?: string | null
          address?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          emergency_contact_relation?: string | null
          contract_type?: string | null
          contract_start?: string | null
          contract_end?: string | null
          left_on?: string | null
        }
        Relationships: []
      }
      timetables: {
        Row: {
          class_id: string
          created_at: string
          day_of_week: number
          end_time: string
          id: string
          start_time: string
          subject_id: string | null
          teacher_id: string | null
        }
        Insert: {
          class_id: string
          created_at?: string
          day_of_week: number
          end_time: string
          id?: string
          start_time: string
          subject_id?: string | null
          teacher_id?: string | null
        }
        Update: {
          class_id?: string
          created_at?: string
          day_of_week?: number
          end_time?: string
          id?: string
          start_time?: string
          subject_id?: string | null
          teacher_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "timetables_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetables_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetables_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      weekly_assessments: {
        Row: {
          academic_year: string
          class_id: string | null
          created_at: string
          id: string
          max_score: number
          recorded_by: string | null
          score: number
          student_id: string
          subject_id: string
          trimester: string
          updated_at: string
          week_no: number
        }
        Insert: {
          academic_year: string
          class_id?: string | null
          created_at?: string
          id?: string
          max_score?: number
          recorded_by?: string | null
          score: number
          student_id: string
          subject_id: string
          trimester: string
          updated_at?: string
          week_no: number
        }
        Update: {
          academic_year?: string
          class_id?: string | null
          created_at?: string
          id?: string
          max_score?: number
          recorded_by?: string | null
          score?: number
          student_id?: string
          subject_id?: string
          trimester?: string
          updated_at?: string
          week_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "weekly_assessments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_assessments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_assessments_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_confirm_user: { Args: { _user_id: string }; Returns: undefined }
      admin_delete_user: { Args: { _user_id: string }; Returns: undefined }
      admin_set_user_password: {
        Args: { _password: string; _user_id: string }
        Returns: undefined
      }
      get_report_card: { Args: { _token: string }; Returns: Json }
      grade_for: { Args: { _score: number }; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      replace_timetable: { Args: { _rows: Json }; Returns: number }
      review_subject_results: {
        Args: { _academic_year: string; _class_id: string; _decision: string; _note?: string; _subject_id: string; _trimester: string }
        Returns: number
      }
      save_submission_note: {
        Args: { _academic_year: string; _class_id: string; _note: string; _subject_id: string; _trimester: string }
        Returns: undefined
      }
      mark_letter_read: { Args: { _letter_id: string }; Returns: undefined }
      make_old_students: {
        Args: { _note?: string | null; _student_ids: string[]; _year?: string | null }
        Returns: number
      }
      restore_old_student: { Args: { _student_id: string }; Returns: undefined }
      record_years: { Args: never; Returns: string[] }
      year_student_records: {
        Args: { _class_id?: string; _student_id?: string; _year?: string }
        Returns: {
          academic_year: string
          average: number | null
          billed: number
          class_id: string
          class_name: string | null
          class_size: number | null
          days_present: number
          days_recorded: number
          joined_on: string
          left_on: string | null
          outcome: string | null
          overall_position: number | null
          owed: number
          paid: number
          still_enrolled: boolean
          student_code: string | null
          student_id: string
          student_name: string | null
          subjects: number
          terms: string[]
        }[]
      }
      set_staff_salary: {
        Args: { _effective: string | null; _reason: string; _salary: number; _teacher_id: string }
        Returns: undefined
      }
      student_balance: { Args: { _student_id: string }; Returns: number }
      teacher_can_edit_result: {
        Args: { _class_id: string; _subject_id: string; _user_id: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "super_admin" | "admin" | "teacher" | "student" | "parent"
      attendance_status_t: "present" | "absent" | "late" | "excused"
      bill_status_t: "unpaid" | "partial" | "paid" | "overdue"
      bill_type_t: "tuition" | "books" | "transport" | "meal" | "misc"
      gender_t: "male" | "female" | "other"
      letter_type_t:
        | "employment"
        | "appointment"
        | "promotion"
        | "warning"
        | "termination"
        | "payslip"
      payment_method_t: "mobile_money" | "bank_transfer" | "cash" | "card"
      staff_status_t: "active" | "suspended" | "terminated" | "on_leave"
      student_status_t:
        | "active"
        | "suspended"
        | "transferred"
        | "graduated"
        | "withdrawn"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["super_admin", "admin", "teacher", "student", "parent"],
      attendance_status_t: ["present", "absent", "late", "excused"],
      bill_status_t: ["unpaid", "partial", "paid", "overdue"],
      bill_type_t: ["tuition", "books", "transport", "meal", "misc"],
      gender_t: ["male", "female", "other"],
      letter_type_t: [
        "employment",
        "appointment",
        "promotion",
        "warning",
        "termination",
        "payslip",
      ],
      payment_method_t: ["mobile_money", "bank_transfer", "cash", "card"],
      staff_status_t: ["active", "suspended", "terminated", "on_leave"],
      student_status_t: [
        "active",
        "suspended",
        "transferred",
        "graduated",
        "withdrawn",
      ],
    },
  },
} as const
