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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value?: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      attendance: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          check_in: string | null
          check_out: string | null
          created_at: string
          id: string
          marked_by: string | null
          notes: string | null
          status: string
          updated_at: string
          user_id: string
          work_date: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          check_in?: string | null
          check_out?: string | null
          created_at?: string
          id?: string
          marked_by?: string | null
          notes?: string | null
          status: string
          updated_at?: string
          user_id: string
          work_date?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          check_in?: string | null
          check_out?: string | null
          created_at?: string
          id?: string
          marked_by?: string | null
          notes?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          work_date?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string
          entity_label: string | null
          entity_type: string
          field_name: string | null
          id: string
          new_value: string | null
          old_value: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id: string
          entity_label?: string | null
          entity_type: string
          field_name?: string | null
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string
          entity_label?: string | null
          entity_type?: string
          field_name?: string | null
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Relationships: []
      }
      departments: {
        Row: {
          created_at: string
          description: string | null
          head_id: string | null
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          head_id?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          head_id?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      designations: {
        Row: {
          created_at: string
          default_role: Database["public"]["Enums"]["app_role"] | null
          department_id: string | null
          description: string | null
          id: string
          is_head: boolean
          level: string | null
          reports_to_designation_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          default_role?: Database["public"]["Enums"]["app_role"] | null
          department_id?: string | null
          description?: string | null
          id?: string
          is_head: boolean
          level?: string | null
          reports_to_designation_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          default_role?: Database["public"]["Enums"]["app_role"] | null
          department_id?: string | null
          description?: string | null
          id?: string
          is_head?: boolean
          level?: string | null
          reports_to_designation_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      discount_approvals: {
        Row: {
          approver_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          kind: string
          lead_id: string
          quotation_id: string | null
          reason: string | null
          requested_by: string
          requested_percent: number
          status: string
          updated_at: string
          used_at: string | null
        }
        Insert: {
          approver_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          kind?: string
          lead_id: string
          quotation_id?: string | null
          reason?: string | null
          requested_by: string
          requested_percent: number
          status?: string
          updated_at?: string
          used_at?: string | null
        }
        Update: {
          approver_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          kind?: string
          lead_id?: string
          quotation_id?: string | null
          reason?: string | null
          requested_by?: string
          requested_percent?: number
          status?: string
          updated_at?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discount_approvals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discount_approvals_quotation_id_fkey"
            columns: ["quotation_id"]
            isOneToOne: false
            referencedRelation: "quotations"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_documents: {
        Row: {
          content_type: string | null
          created_at: string
          doc_type: string
          file_name: string
          id: string
          size_bytes: number | null
          storage_path: string
          title: string
          updated_at: string
          uploaded_by: string | null
          user_id: string
        }
        Insert: {
          content_type?: string | null
          created_at?: string
          doc_type?: string
          file_name: string
          id?: string
          size_bytes?: number | null
          storage_path: string
          title: string
          updated_at?: string
          uploaded_by?: string | null
          user_id: string
        }
        Update: {
          content_type?: string | null
          created_at?: string
          doc_type?: string
          file_name?: string
          id?: string
          size_bytes?: number | null
          storage_path?: string
          title?: string
          updated_at?: string
          uploaded_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      employee_personal_contacts: {
        Row: {
          created_at: string
          personal_phone: string
          user_id: string
        }
        Insert: {
          created_at?: string
          personal_phone: string
          user_id: string
        }
        Update: {
          created_at?: string
          personal_phone?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_personal_contacts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      escalation_attachments: {
        Row: {
          content_type: string | null
          created_at: string
          escalation_id: string
          file_name: string
          id: string
          size_bytes: number | null
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          content_type?: string | null
          created_at?: string
          escalation_id: string
          file_name: string
          id?: string
          size_bytes?: number | null
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          content_type?: string | null
          created_at?: string
          escalation_id?: string
          file_name?: string
          id?: string
          size_bytes?: number | null
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      escalation_events: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string | null
          actor_side: string
          created_at: string
          escalation_id: string
          id: string
          note: string | null
          project_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_name?: string | null
          actor_side: string
          created_at?: string
          escalation_id: string
          id?: string
          note?: string | null
          project_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string | null
          actor_side?: string
          created_at?: string
          escalation_id?: string
          id?: string
          note?: string | null
          project_id?: string
        }
        Relationships: []
      }
      escalations: {
        Row: {
          closed_at: string | null
          created_at: string
          customer_feedback: string | null
          details: string | null
          id: string
          project_id: string
          raised_by: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["escalation_status"]
          title: string
          updated_at: string
        }
        Insert: {
          closed_at?: string | null
          created_at?: string
          customer_feedback?: string | null
          details?: string | null
          id?: string
          project_id: string
          raised_by: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status: Database["public"]["Enums"]["escalation_status"]
          title: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          customer_feedback?: string | null
          details?: string | null
          id?: string
          project_id?: string
          raised_by?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["escalation_status"]
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      holidays: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          holiday_date: string
          id: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          holiday_date: string
          id?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          holiday_date?: string
          id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      lead_activities: {
        Row: {
          activity_type: string
          completed_at: string
          created_at: string
          duration_minutes: number | null
          id: string
          lead_id: string
          notes: string | null
          outcome: string | null
          scheduled_for: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          activity_type: string
          completed_at: string
          created_at?: string
          duration_minutes?: number | null
          id?: string
          lead_id: string
          notes?: string | null
          outcome?: string | null
          scheduled_for?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          activity_type?: string
          completed_at?: string
          created_at?: string
          duration_minutes?: number | null
          id?: string
          lead_id?: string
          notes?: string | null
          outcome?: string | null
          scheduled_for?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          address: string | null
          area_sqft: number | null
          assigned_to: string
          bhk: string | null
          budget: number | null
          city: string | null
          closed_at: string | null
          created_at: string
          created_by: string | null
          email: string | null
          heard_from: string | null
          id: string
          layout_url: string | null
          lead_code: string | null
          name: string
          next_follow_up: string | null
          notes: string | null
          phone: string | null
          picture_url: string | null
          pincode: string | null
          project_type: string
          property_type: string | null
          requirement: string | null
          source: string | null
          state: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          address?: string | null
          area_sqft?: number | null
          assigned_to: string
          bhk?: string | null
          budget?: number | null
          city?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          heard_from?: string | null
          id?: string
          layout_url?: string | null
          lead_code?: string | null
          name: string
          next_follow_up?: string | null
          notes?: string | null
          phone?: string | null
          picture_url?: string | null
          pincode?: string | null
          project_type: string
          property_type?: string | null
          requirement?: string | null
          source?: string | null
          state?: string | null
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string | null
          area_sqft?: number | null
          assigned_to?: string
          bhk?: string | null
          budget?: number | null
          city?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          heard_from?: string | null
          id?: string
          layout_url?: string | null
          lead_code?: string | null
          name?: string
          next_follow_up?: string | null
          notes?: string | null
          phone?: string | null
          picture_url?: string | null
          pincode?: string | null
          project_type?: string
          property_type?: string | null
          requirement?: string | null
          source?: string | null
          state?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      leave_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          end_date: string
          id: string
          leave_type: string
          reason: string | null
          start_date: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          end_date: string
          id?: string
          leave_type: string
          reason?: string | null
          start_date: string
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          end_date?: string
          id?: string
          leave_type?: string
          reason?: string | null
          start_date?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          is_read: boolean
          link: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          is_read: boolean
          link?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      offer_letters: {
        Row: {
          annual_ctc: number
          body: string | null
          candidate_email: string | null
          candidate_name: string
          candidate_phone: string | null
          created_at: string
          created_by: string | null
          department_id: string | null
          designation_id: string | null
          designation_title: string | null
          id: string
          joining_date: string | null
          status: string
          updated_at: string
        }
        Insert: {
          annual_ctc: number
          body?: string | null
          candidate_email?: string | null
          candidate_name: string
          candidate_phone?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          designation_id?: string | null
          designation_title?: string | null
          id?: string
          joining_date?: string | null
          status: string
          updated_at?: string
        }
        Update: {
          annual_ctc?: number
          body?: string | null
          candidate_email?: string | null
          candidate_name?: string
          candidate_phone?: string | null
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          designation_id?: string | null
          designation_title?: string | null
          id?: string
          joining_date?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_events: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_name: string | null
          actor_side: string
          amount: number | null
          created_at: string
          id: string
          note: string | null
          payment_request_id: string | null
          project_id: string | null
          quotation_id: string | null
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_side: string
          amount?: number | null
          created_at?: string
          id?: string
          note?: string | null
          payment_request_id?: string | null
          project_id?: string | null
          quotation_id?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_name?: string | null
          actor_side?: string
          amount?: number | null
          created_at?: string
          id?: string
          note?: string | null
          payment_request_id?: string | null
          project_id?: string | null
          quotation_id?: string | null
        }
        Relationships: []
      }
      payment_requests: {
        Row: {
          amount: number
          assigned_to: string | null
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          customer_email: string | null
          customer_name: string
          customer_note: string | null
          id: string
          lead_id: string
          link_sent_at: string | null
          method: string
          notes: string | null
          project_id: string | null
          project_payment_id: string | null
          proof_path: string | null
          public_token: string | null
          purpose: string
          quotation_id: string
          requested_by: string | null
          status: string
          updated_at: string
        }
        Insert: {
          amount: number
          assigned_to?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          customer_email?: string | null
          customer_name: string
          customer_note?: string | null
          id?: string
          lead_id: string
          link_sent_at?: string | null
          method: string
          notes?: string | null
          project_id?: string | null
          project_payment_id?: string | null
          proof_path?: string | null
          public_token?: string | null
          purpose: string
          quotation_id: string
          requested_by?: string | null
          status: string
          updated_at?: string
        }
        Update: {
          amount?: number
          assigned_to?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          customer_email?: string | null
          customer_name?: string
          customer_note?: string | null
          id?: string
          lead_id?: string
          link_sent_at?: string | null
          method?: string
          notes?: string | null
          project_id?: string | null
          project_payment_id?: string | null
          proof_path?: string | null
          public_token?: string | null
          purpose?: string
          quotation_id?: string
          requested_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      performance_reviews: {
        Row: {
          comments: string | null
          created_at: string
          goals_met: number | null
          id: string
          improvements: string | null
          period_month: string
          rating: number
          reviewer_id: string | null
          strengths: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          comments?: string | null
          created_at?: string
          goals_met?: number | null
          id?: string
          improvements?: string | null
          period_month: string
          rating: number
          reviewer_id?: string | null
          strengths?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          comments?: string | null
          created_at?: string
          goals_met?: number | null
          id?: string
          improvements?: string | null
          period_month?: string
          rating?: number
          reviewer_id?: string | null
          strengths?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      permissions: {
        Row: {
          action: string
          created_at: string
          id: string
          resource: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: string
          resource: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          resource?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          company: string | null
          created_at: string
          department_id: string | null
          designation: string | null
          designation_id: string | null
          email: string | null
          employee_code: string | null
          full_name: string | null
          id: string
          is_active: boolean
          joined_on: string
          manager_id: string | null
          manager_locked: boolean
          phone: string | null
          updated_at: string
        }
        Insert: {
          company?: string | null
          created_at?: string
          department_id?: string | null
          designation?: string | null
          designation_id?: string | null
          email?: string | null
          employee_code?: string | null
          full_name?: string | null
          id: string
          is_active?: boolean
          joined_on?: string
          manager_id?: string | null
          manager_locked?: boolean
          phone?: string | null
          updated_at?: string
        }
        Update: {
          company?: string | null
          created_at?: string
          department_id?: string | null
          designation?: string | null
          designation_id?: string | null
          email?: string | null
          employee_code?: string | null
          full_name?: string | null
          id?: string
          is_active?: boolean
          joined_on?: string
          manager_id?: string | null
          manager_locked?: boolean
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      project_assignments: {
        Row: {
          actor_id: string | null
          created_at: string
          from_department_id: string | null
          from_owner_id: string | null
          id: string
          note: string | null
          project_id: string
          to_department_id: string | null
          to_owner_id: string | null
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          from_department_id?: string | null
          from_owner_id?: string | null
          id?: string
          note?: string | null
          project_id: string
          to_department_id?: string | null
          to_owner_id?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from_department_id?: string | null
          from_owner_id?: string | null
          id?: string
          note?: string | null
          project_id?: string
          to_department_id?: string | null
          to_owner_id?: string | null
        }
        Relationships: []
      }
      project_date_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          id: string
          new_date: string
          old_date: string | null
          project_id: string
          reason: string | null
          requested_by: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          id?: string
          new_date: string
          old_date?: string | null
          project_id: string
          reason?: string | null
          requested_by: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          id?: string
          new_date?: string
          old_date?: string | null
          project_id?: string
          reason?: string | null
          requested_by?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_date_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_files: {
        Row: {
          category: string
          content_type: string | null
          created_at: string
          file_name: string
          id: string
          is_customer_visible: boolean
          lead_id: string | null
          project_id: string | null
          size_bytes: number | null
          storage_path: string
          title: string | null
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          category: string
          content_type?: string | null
          created_at?: string
          file_name: string
          id?: string
          is_customer_visible: boolean
          lead_id?: string | null
          project_id?: string | null
          size_bytes?: number | null
          storage_path: string
          title?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          category?: string
          content_type?: string | null
          created_at?: string
          file_name?: string
          id?: string
          is_customer_visible?: boolean
          lead_id?: string | null
          project_id?: string | null
          size_bytes?: number | null
          storage_path?: string
          title?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      project_handovers: {
        Row: {
          created_at: string
          customer_note: string | null
          decided_at: string | null
          execution_assigned_at: string | null
          file_name: string
          file_path: string
          id: string
          kind: string
          note: string | null
          project_id: string
          requested_by: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          customer_note?: string | null
          decided_at?: string | null
          execution_assigned_at?: string | null
          file_name: string
          file_path: string
          id?: string
          kind?: string
          note?: string | null
          project_id: string
          requested_by: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_note?: string | null
          decided_at?: string | null
          execution_assigned_at?: string | null
          file_name?: string
          file_path?: string
          id?: string
          kind?: string
          note?: string | null
          project_id?: string
          requested_by?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_handovers_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_members: {
        Row: {
          added_by: string | null
          created_at: string
          id: string
          project_id: string
          role_note: string | null
          user_id: string
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          id?: string
          project_id: string
          role_note?: string | null
          user_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          id?: string
          project_id?: string
          role_note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      project_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          due_date: string | null
          id: string
          notes: string | null
          paid_at: string | null
          project_id: string
          recorded_by: string | null
          reference: string | null
          stage: string
          status: string
          updated_at: string
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          notes?: string | null
          paid_at?: string | null
          project_id: string
          recorded_by?: string | null
          reference?: string | null
          stage: string
          status: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          notes?: string | null
          paid_at?: string | null
          project_id?: string
          recorded_by?: string | null
          reference?: string | null
          stage?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      project_task_logs: {
        Row: {
          created_at: string
          id: string
          log_date: string
          note: string
          project_id: string
          task_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          log_date?: string
          note: string
          project_id: string
          task_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          log_date?: string
          note?: string
          project_id?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_task_logs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_task_logs_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "project_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      project_tasks: {
        Row: {
          assigned_to: string | null
          attachment_name: string | null
          attachment_path: string | null
          created_at: string
          created_by: string | null
          dates_locked: boolean
          deliverable: string | null
          description: string | null
          due_date: string | null
          id: string
          project_id: string
          sort_order: number | null
          start_date: string | null
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          assigned_to?: string | null
          attachment_name?: string | null
          attachment_path?: string | null
          created_at?: string
          created_by?: string | null
          dates_locked?: boolean
          deliverable?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          project_id: string
          sort_order?: number | null
          start_date?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          attachment_name?: string | null
          attachment_path?: string | null
          created_at?: string
          created_by?: string | null
          dates_locked?: boolean
          deliverable?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          project_id?: string
          sort_order?: number | null
          start_date?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_updates: {
        Row: {
          actor_id: string | null
          amount: number | null
          body: string | null
          created_at: string
          email_sent: boolean
          event_type: string
          id: string
          is_internal: boolean
          project_id: string
          title: string
        }
        Insert: {
          actor_id?: string | null
          amount?: number | null
          body?: string | null
          created_at?: string
          email_sent: boolean
          event_type: string
          id?: string
          is_internal: boolean
          project_id: string
          title: string
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          body?: string | null
          created_at?: string
          email_sent?: boolean
          event_type?: string
          id?: string
          is_internal?: boolean
          project_id?: string
          title?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          advance_paid: number
          awaiting_construction_head: boolean
          created_at: string
          customer_email: string | null
          customer_name: string | null
          customer_user_id: string | null
          department_id: string | null
          end_date: string | null
          id: string
          lead_id: string
          name: string
          notify_customer: boolean
          owner_id: string | null
          parent_project_id: string | null
          quotation_id: string | null
          selected_vendor_id: string | null
          services: Json
          start_date: string | null
          status: string
          total_amount: number
          updated_at: string
        }
        Insert: {
          advance_paid: number
          awaiting_construction_head?: boolean
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          customer_user_id?: string | null
          department_id?: string | null
          end_date?: string | null
          id?: string
          lead_id: string
          name: string
          notify_customer?: boolean
          owner_id?: string | null
          parent_project_id?: string | null
          quotation_id?: string | null
          selected_vendor_id?: string | null
          services?: Json
          start_date?: string | null
          status: string
          total_amount: number
          updated_at?: string
        }
        Update: {
          advance_paid?: number
          awaiting_construction_head?: boolean
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          customer_user_id?: string | null
          department_id?: string | null
          end_date?: string | null
          id?: string
          lead_id?: string
          name?: string
          notify_customer?: boolean
          owner_id?: string | null
          parent_project_id?: string | null
          quotation_id?: string | null
          selected_vendor_id?: string | null
          services?: Json
          start_date?: string | null
          status?: string
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_parent_project_id_fkey"
            columns: ["parent_project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_selected_vendor_id_fkey"
            columns: ["selected_vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["user_id"]
          },
        ]
      }
      quotation_status_history: {
        Row: {
          actor_id: string | null
          actor_label: string | null
          created_at: string
          id: string
          note: string | null
          quotation_id: string
          status: string
        }
        Insert: {
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          id?: string
          note?: string | null
          quotation_id: string
          status: string
        }
        Update: {
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          id?: string
          note?: string | null
          quotation_id?: string
          status?: string
        }
        Relationships: []
      }
      quotations: {
        Row: {
          advance_amount: number
          advance_label: string | null
          advance_percent: number | null
          apons: number
          area_sqft: number | null
          assigned_department_id: string | null
          balance_label: string | null
          created_at: string
          created_by: string | null
          customer_email: string | null
          customer_name: string
          customer_remark: string | null
          decided_at: string | null
          discount_amount: number
          discount_percent: number
          gst_amount: number
          gst_enabled: boolean
          id: string
          items: Json
          lead_id: string
          mrp: number
          notes: string | null
          paid_at: string | null
          parts_count: number | null
          payment_reference: string | null
          payment_schedule: Json | null
          payment_type: string | null
          project_id: string | null
          public_token: string
          purpose: string | null
          quote_number: string
          rate_per_sqft: number
          revision_note: string | null
          root_quotation_id: string | null
          sent_at: string
          special_requirements: string | null
          status: string
          subtotal: number
          superseded_at: string | null
          tax_percent: number
          total_amount: number
          updated_at: string
          valid_until: string | null
          version: number
          viewed_at: string | null
        }
        Insert: {
          advance_amount: number
          advance_label?: string | null
          advance_percent?: number | null
          apons: number
          area_sqft?: number | null
          assigned_department_id?: string | null
          balance_label?: string | null
          created_at?: string
          created_by?: string | null
          customer_email?: string | null
          customer_name: string
          customer_remark?: string | null
          decided_at?: string | null
          discount_amount: number
          discount_percent: number
          gst_amount: number
          gst_enabled: boolean
          id?: string
          items?: Json
          lead_id: string
          mrp: number
          notes?: string | null
          paid_at?: string | null
          parts_count?: number | null
          payment_reference?: string | null
          payment_schedule?: Json | null
          payment_type?: string | null
          project_id?: string | null
          public_token: string
          purpose?: string | null
          quote_number: string
          rate_per_sqft: number
          revision_note?: string | null
          root_quotation_id?: string | null
          sent_at: string
          special_requirements?: string | null
          status: string
          subtotal: number
          superseded_at?: string | null
          tax_percent: number
          total_amount: number
          updated_at?: string
          valid_until?: string | null
          version: number
          viewed_at?: string | null
        }
        Update: {
          advance_amount?: number
          advance_label?: string | null
          advance_percent?: number | null
          apons?: number
          area_sqft?: number | null
          assigned_department_id?: string | null
          balance_label?: string | null
          created_at?: string
          created_by?: string | null
          customer_email?: string | null
          customer_name?: string
          customer_remark?: string | null
          decided_at?: string | null
          discount_amount?: number
          discount_percent?: number
          gst_amount?: number
          gst_enabled?: boolean
          id?: string
          items?: Json
          lead_id?: string
          mrp?: number
          notes?: string | null
          paid_at?: string | null
          parts_count?: number | null
          payment_reference?: string | null
          payment_schedule?: Json | null
          payment_type?: string | null
          project_id?: string | null
          public_token?: string
          purpose?: string | null
          quote_number?: string
          rate_per_sqft?: number
          revision_note?: string | null
          root_quotation_id?: string | null
          sent_at?: string
          special_requirements?: string | null
          status?: string
          subtotal?: number
          superseded_at?: string | null
          tax_percent?: number
          total_amount?: number
          updated_at?: string
          valid_until?: string | null
          version?: number
          viewed_at?: string | null
        }
        Relationships: []
      }
      receipt_counters: {
        Row: {
          fy: string
          last_seq: number
          updated_at: string
        }
        Insert: {
          fy: string
          last_seq: number
          updated_at?: string
        }
        Update: {
          fy?: string
          last_seq?: number
          updated_at?: string
        }
        Relationships: []
      }
      receipts: {
        Row: {
          fy: string
          id: string
          issued_at: string
          payment_request_id: string
          receipt_no: string
          seq: number
        }
        Insert: {
          fy: string
          id?: string
          issued_at: string
          payment_request_id: string
          receipt_no: string
          seq: number
        }
        Update: {
          fy?: string
          id?: string
          issued_at?: string
          payment_request_id?: string
          receipt_no?: string
          seq?: number
        }
        Relationships: []
      }
      refund_requests: {
        Row: {
          amount: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          payment_request_id: string | null
          processed_at: string | null
          project_id: string | null
          reason: string | null
          reference: string | null
          requested_by: string
          status: string
          updated_at: string
        }
        Insert: {
          amount: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          payment_request_id?: string | null
          processed_at?: string | null
          project_id?: string | null
          reason?: string | null
          reference?: string | null
          requested_by?: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          payment_request_id?: string | null
          processed_at?: string | null
          project_id?: string | null
          reason?: string | null
          reference?: string | null
          requested_by?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_requests_payment_request_id_fkey"
            columns: ["payment_request_id"]
            isOneToOne: false
            referencedRelation: "payment_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refund_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_slips: {
        Row: {
          allowances: number
          basic: number
          created_at: string
          created_by: string | null
          days_paid: number
          deductions: number
          hra: number
          id: string
          notes: string | null
          period_month: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          allowances: number
          basic: number
          created_at?: string
          created_by?: string | null
          days_paid: number
          deductions: number
          hra: number
          id?: string
          notes?: string | null
          period_month: string
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          allowances?: number
          basic?: number
          created_at?: string
          created_by?: string | null
          days_paid?: number
          deductions?: number
          hra?: number
          id?: string
          notes?: string | null
          period_month?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sales_targets: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          lead_target: number
          period_month: string
          revenue_target: number
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          lead_target: number
          period_month: string
          revenue_target: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          lead_target?: number
          period_month?: string
          revenue_target?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      services: {
        Row: {
          created_at: string
          default_amount: number
          department_id: string | null
          id: string
          is_active: boolean
          name: string
        }
        Insert: {
          created_at?: string
          default_amount: number
          department_id?: string | null
          id?: string
          is_active: boolean
          name: string
        }
        Update: {
          created_at?: string
          default_amount?: number
          department_id?: string | null
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: []
      }
      site_visit_requests: {
        Row: {
          approver_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          project_id: string
          purpose: string | null
          requested_by: string
          status: string
          updated_at: string
          used_at: string | null
          visit_date: string
        }
        Insert: {
          approver_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          project_id: string
          purpose?: string | null
          requested_by: string
          status?: string
          updated_at?: string
          used_at?: string | null
          visit_date: string
        }
        Update: {
          approver_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          project_id?: string
          purpose?: string | null
          requested_by?: string
          status?: string
          updated_at?: string
          used_at?: string | null
          visit_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_visit_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      user_permissions: {
        Row: {
          action: string
          created_at: string
          expires_at: string | null
          granted_by: string | null
          id: string
          module: string
          note: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          expires_at?: string | null
          granted_by?: string | null
          id?: string
          module: string
          note?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          expires_at?: string | null
          granted_by?: string | null
          id?: string
          module?: string
          note?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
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
      vendor_bids: {
        Row: {
          id: string
          project_id: string
          quotation_id: string
          rates: Json
          submitted_at: string
          total: number
          vendor_id: string
        }
        Insert: {
          id?: string
          project_id: string
          quotation_id: string
          rates: Json
          submitted_at?: string
          total: number
          vendor_id: string
        }
        Update: {
          id?: string
          project_id?: string
          quotation_id?: string
          rates?: Json
          submitted_at?: string
          total?: number
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_bids_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_bids_quotation_id_fkey"
            columns: ["quotation_id"]
            isOneToOne: false
            referencedRelation: "quotations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_bids_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["user_id"]
          },
        ]
      }
      vendors: {
        Row: {
          address: string
          created_at: string
          is_active: boolean
          name: string
          phone: string
          pincode: string
          user_id: string
        }
        Insert: {
          address: string
          created_at?: string
          is_active?: boolean
          name: string
          phone: string
          pincode: string
          user_id: string
        }
        Update: {
          address?: string
          created_at?: string
          is_active?: boolean
          name?: string
          phone?: string
          pincode?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendors_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      work_logs: {
        Row: {
          created_at: string
          hours: number | null
          id: string
          log_date: string
          project_id: string | null
          summary: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          hours?: number | null
          id?: string
          log_date?: string
          project_id?: string | null
          summary: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          hours?: number | null
          id?: string
          log_date?: string
          project_id?: string | null
          summary?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_logs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_attendance_month: {
        Args: { _month: string; _user: string }
        Returns: number
      }
      assert_execution_ready: { Args: { _project: string }; Returns: undefined }
      attendance_paid_days: {
        Args: { _month: string; _user: string }
        Returns: number
      }
      can_grant_permission: {
        Args: { _grantor: string; _target: string }
        Returns: boolean
      }
      can_manage_project: {
        Args: { _project: string; _user: string }
        Returns: boolean
      }
      can_read_project_money: {
        Args: { _project: string; _user: string }
        Returns: boolean
      }
      can_reassign_manager: {
        Args: { _actor: string; _new_manager: string; _target: string }
        Returns: boolean
      }
      can_see_project: {
        Args: { _project: string; _user: string }
        Returns: boolean
      }
      can_set_project_dates: {
        Args: { _project: string; _user: string }
        Returns: boolean
      }
      can_view_user: {
        Args: { _target: string; _viewer: string }
        Returns: boolean
      }
      confirm_project_payment: {
        Args: { _notes: string; _request: string }
        Returns: Json
      }
      decide_final_execution_handover: {
        Args: { _approve: boolean; _handover: string; _note: string }
        Returns: string
      }
      execution_closure_checks: { Args: { _project: string }; Returns: Json }
      finalize_execution_payment: {
        Args: { _quotation: string; _reference: string }
        Returns: Json
      }
      financial_year: { Args: { _at: string }; Returns: string }
      get_execution_closure_checks: {
        Args: { _project: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_construction_head: {
        Args: { _project: string; _user: string }
        Returns: boolean
      }
      is_downline: {
        Args: { _target: string; _viewer: string }
        Returns: boolean
      }
      is_finance_lead: { Args: { _user: string }; Returns: boolean }
      is_finance_member: { Args: { _user: string }; Returns: boolean }
      is_hr: { Args: { _user: string }; Returns: boolean }
      is_team_scope_head: {
        Args: { _actor: string; _target: string }
        Returns: boolean
      }
      issue_receipt_number: { Args: { _request_id: string }; Returns: string }
      list_visible_projects: { Args: never; Returns: Json[] }
      notify_super_admins: {
        Args: { _body: string; _link: string; _title: string }
        Returns: undefined
      }
      path_uuid: { Args: { _path: string; _prefix: string }; Returns: string }
      project_payment_status: { Args: { _project: string }; Returns: Json }
      reassign_team_manager: {
        Args: { _new_manager: string; _target: string }
        Returns: undefined
      }
      resolve_reporting_head: {
        Args: { _department_id: string; _designation_id: string; _user: string }
        Returns: string
      }
      select_project_vendor: {
        Args: { _project: string; _vendor: string }
        Returns: undefined
      }
      send_followup_digest: { Args: never; Returns: number }
      submit_vendor_bid: {
        Args: { _project: string; _rates: Json }
        Returns: string
      }
      super_admin_exists: { Args: never; Returns: boolean }
      vendor_can_bid: {
        Args: { _project: string; _user: string }
        Returns: boolean
      }
      vendor_opportunities: { Args: never; Returns: Json[] }
    }
    Enums: {
      app_role:
        | "super_admin"
        | "sales_head"
        | "sales_executive"
        | "customer"
        | "team_head"
        | "team_member"
        | "finance_head"
        | "finance_manager"
        | "finance_executive"
        | "hr_head"
        | "hr_executive"
        | "vendor"
      escalation_status: "open" | "resolved" | "closed"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
      app_role: [
        "super_admin",
        "sales_head",
        "sales_executive",
        "customer",
        "team_head",
        "team_member",
        "finance_head",
        "finance_manager",
        "finance_executive",
        "hr_head",
        "hr_executive",
        "vendor",
      ],
      escalation_status: ["open", "resolved", "closed"],
    },
  },
} as const
