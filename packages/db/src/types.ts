
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "account_stats_daily": {
                  Row: {
                    "brand_id": string,"day": string,"followers": number | null,"interactions": number | null,"reach": number | null,"social_account_id": string,"views": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"day": string,"followers"?: number | null,"interactions"?: number | null,"reach"?: number | null,"social_account_id": string,"views"?: number | null
                  }
                  Update: {
                    "brand_id"?: string,"day"?: string,"followers"?: number | null,"interactions"?: number | null,"reach"?: number | null,"social_account_id"?: string,"views"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_stats_daily_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_stats_daily_social_account_id_brand_id_fkey"
      columns: ["social_account_id","brand_id"]
isOneToOne: false
      referencedRelation: "social_accounts"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"activities": {
                  Row: {
                    "all_day": boolean,"assignees": (string)[],"brand_id": string | null,"campaign_id": string | null,"color": string | null,"created_at": string,"created_by": string | null,"ends_at": string | null,"id": string,"kind": Database["public"]['Enums']["activity_kind"],"location": string,"notes": string,"recurrence": Database["public"]['Enums']["recurrence"],"recurrence_until": string | null,"starts_at": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "all_day"?: boolean,"assignees"?: (string)[],"brand_id"?: string | null,"campaign_id"?: string | null,"color"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["activity_kind"],"location"?: string,"notes"?: string,"recurrence"?: Database["public"]['Enums']["recurrence"],"recurrence_until"?: string | null,"starts_at": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "all_day"?: boolean,"assignees"?: (string)[],"brand_id"?: string | null,"campaign_id"?: string | null,"color"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["activity_kind"],"location"?: string,"notes"?: string,"recurrence"?: Database["public"]['Enums']["recurrence"],"recurrence_until"?: string | null,"starts_at"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "activities_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activities_campaign_id_brand_id_fkey"
      columns: ["campaign_id","brand_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"ad_account_state": {
                  Row: {
                    "account_status": number | null,"ad_account_external_id": string,"amount_spent": number | null,"attempted_at": string | null,"balance": number | null,"currency": string | null,"error": string | null,"spend_cap": number | null,"synced_at": string | null,"timezone_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_status"?: number | null,"ad_account_external_id": string,"amount_spent"?: number | null,"attempted_at"?: string | null,"balance"?: number | null,"currency"?: string | null,"error"?: string | null,"spend_cap"?: number | null,"synced_at"?: string | null,"timezone_name"?: string | null
                  }
                  Update: {
                    "account_status"?: number | null,"ad_account_external_id"?: string,"amount_spent"?: number | null,"attempted_at"?: string | null,"balance"?: number | null,"currency"?: string | null,"error"?: string | null,"spend_cap"?: number | null,"synced_at"?: string | null,"timezone_name"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"ad_accounts": {
                  Row: {
                    "access_token_secret_id": string,"brand_id": string,"created_at": string,"currency": string,"external_id": string,"id": string,"last_error": string | null,"last_synced_at": string | null,"name": string,"rate_limited_until": string | null,"status": Database["public"]['Enums']["ad_account_status"],"token_expires_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "access_token_secret_id": string,"brand_id": string,"created_at"?: string,"currency": string,"external_id": string,"id"?: string,"last_error"?: string | null,"last_synced_at"?: string | null,"name": string,"rate_limited_until"?: string | null,"status"?: Database["public"]['Enums']["ad_account_status"],"token_expires_at"?: string | null
                  }
                  Update: {
                    "access_token_secret_id"?: string,"brand_id"?: string,"created_at"?: string,"currency"?: string,"external_id"?: string,"id"?: string,"last_error"?: string | null,"last_synced_at"?: string | null,"name"?: string,"rate_limited_until"?: string | null,"status"?: Database["public"]['Enums']["ad_account_status"],"token_expires_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ad_accounts_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"ad_campaign_caps": {
                  Row: {
                    "ad_account_external_id": string,"campaign_id": string,"monthly_cap": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_account_external_id": string,"campaign_id": string,"monthly_cap": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "ad_account_external_id"?: string,"campaign_id"?: string,"monthly_cap"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"ad_campaign_state": {
                  Row: {
                    "ad_account_external_id": string,"campaign_id": string,"daily_budget": number | null,"effective_status": string,"lifetime_budget": number | null,"name": string,"not_running_reads": number,"running": boolean,"stop_time": string | null,"stopped_at": string | null,"synced_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_account_external_id": string,"campaign_id": string,"daily_budget"?: number | null,"effective_status": string,"lifetime_budget"?: number | null,"name"?: string,"not_running_reads"?: number,"running": boolean,"stop_time"?: string | null,"stopped_at"?: string | null,"synced_at"?: string
                  }
                  Update: {
                    "ad_account_external_id"?: string,"campaign_id"?: string,"daily_budget"?: number | null,"effective_status"?: string,"lifetime_budget"?: number | null,"name"?: string,"not_running_reads"?: number,"running"?: boolean,"stop_time"?: string | null,"stopped_at"?: string | null,"synced_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ad_insights_daily": {
                  Row: {
                    "ad_plan_id": string,"clicks": number | null,"day": string,"engagements": number | null,"impressions": number | null,"leads": number | null,"link_clicks": number | null,"purchases": number | null,"reach": number | null,"spend": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_plan_id": string,"clicks"?: number | null,"day": string,"engagements"?: number | null,"impressions"?: number | null,"leads"?: number | null,"link_clicks"?: number | null,"purchases"?: number | null,"reach"?: number | null,"spend"?: number | null
                  }
                  Update: {
                    "ad_plan_id"?: string,"clicks"?: number | null,"day"?: string,"engagements"?: number | null,"impressions"?: number | null,"leads"?: number | null,"link_clicks"?: number | null,"purchases"?: number | null,"reach"?: number | null,"spend"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ad_insights_daily_ad_plan_id_fkey"
      columns: ["ad_plan_id"]
isOneToOne: false
      referencedRelation: "ad_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"ad_insights_totals": {
                  Row: {
                    "ad_plan_id": string,"clicks": number | null,"date_start": string,"date_stop": string,"engagements": number | null,"impressions": number | null,"leads": number | null,"link_clicks": number | null,"purchases": number | null,"reach": number | null,"spend": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_plan_id": string,"clicks"?: number | null,"date_start": string,"date_stop": string,"engagements"?: number | null,"impressions"?: number | null,"leads"?: number | null,"link_clicks"?: number | null,"purchases"?: number | null,"reach"?: number | null,"spend"?: number | null
                  }
                  Update: {
                    "ad_plan_id"?: string,"clicks"?: number | null,"date_start"?: string,"date_stop"?: string,"engagements"?: number | null,"impressions"?: number | null,"leads"?: number | null,"link_clicks"?: number | null,"purchases"?: number | null,"reach"?: number | null,"spend"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ad_insights_totals_ad_plan_id_fkey"
      columns: ["ad_plan_id"]
isOneToOne: true
      referencedRelation: "ad_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"ad_plans": {
                  Row: {
                    "ad_account_id": string | null,"ads_manager_url": string,"brand_id": string,"budget_changed_at": string | null,"budget_mxn": number,"budget_type": Database["public"]['Enums']["ad_budget_type"],"campaign_id": string | null,"created_at": string,"created_by": string | null,"ends_on": string | null,"id": string,"insights_error": string | null,"insights_requested_at": string | null,"insights_synced_at": string | null,"meta_campaign_id": string | null,"meta_campaign_name": string | null,"name": string,"notes": string,"objective": Database["public"]['Enums']["ad_objective"],"starts_on": string,"status": Database["public"]['Enums']["ad_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_account_id"?: string | null,"ads_manager_url"?: string,"brand_id": string,"budget_changed_at"?: string | null,"budget_mxn": number,"budget_type"?: Database["public"]['Enums']["ad_budget_type"],"campaign_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_on"?: string | null,"id"?: string,"insights_error"?: string | null,"insights_requested_at"?: string | null,"insights_synced_at"?: string | null,"meta_campaign_id"?: string | null,"meta_campaign_name"?: string | null,"name": string,"notes"?: string,"objective": Database["public"]['Enums']["ad_objective"],"starts_on": string,"status"?: Database["public"]['Enums']["ad_status"],"updated_at"?: string
                  }
                  Update: {
                    "ad_account_id"?: string | null,"ads_manager_url"?: string,"brand_id"?: string,"budget_changed_at"?: string | null,"budget_mxn"?: number,"budget_type"?: Database["public"]['Enums']["ad_budget_type"],"campaign_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_on"?: string | null,"id"?: string,"insights_error"?: string | null,"insights_requested_at"?: string | null,"insights_synced_at"?: string | null,"meta_campaign_id"?: string | null,"meta_campaign_name"?: string | null,"name"?: string,"notes"?: string,"objective"?: Database["public"]['Enums']["ad_objective"],"starts_on"?: string,"status"?: Database["public"]['Enums']["ad_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ad_plans_ad_account_fk"
      columns: ["ad_account_id","brand_id"]
isOneToOne: false
      referencedRelation: "ad_accounts"
      referencedColumns: ["id","brand_id"]
    },{
      foreignKeyName: "ad_plans_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ad_plans_campaign_id_brand_id_fkey"
      columns: ["campaign_id","brand_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"ad_post_links": {
                  Row: {
                    "ad_account_external_id": string,"ad_id": string,"ad_name": string,"checked_at": string,"created_time": string | null,"effective_status": string | null,"has_recent_spend": boolean,"instagram_media_id": string | null,"instagram_user_id": string | null,"mapping": string,"owner_checked_at": string | null,"story_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_account_external_id": string,"ad_id": string,"ad_name"?: string,"checked_at"?: string,"created_time"?: string | null,"effective_status"?: string | null,"has_recent_spend"?: boolean,"instagram_media_id"?: string | null,"instagram_user_id"?: string | null,"mapping": string,"owner_checked_at"?: string | null,"story_id"?: string | null
                  }
                  Update: {
                    "ad_account_external_id"?: string,"ad_id"?: string,"ad_name"?: string,"checked_at"?: string,"created_time"?: string | null,"effective_status"?: string | null,"has_recent_spend"?: boolean,"instagram_media_id"?: string | null,"instagram_user_id"?: string | null,"mapping"?: string,"owner_checked_at"?: string | null,"story_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"ad_post_scans": {
                  Row: {
                    "ad_account_external_id": string,"ads_no_account": number,"ads_no_id": number,"ads_ok": number,"error": string | null,"scanned_at": string | null,"spend_checked_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_account_external_id": string,"ads_no_account"?: number,"ads_no_id"?: number,"ads_ok"?: number,"error"?: string | null,"scanned_at"?: string | null,"spend_checked_at"?: string | null
                  }
                  Update: {
                    "ad_account_external_id"?: string,"ads_no_account"?: number,"ads_no_id"?: number,"ads_ok"?: number,"error"?: string | null,"scanned_at"?: string | null,"spend_checked_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"ad_spend_daily": {
                  Row: {
                    "ad_account_external_id": string,"campaign_id": string,"campaign_name": string,"currency": string,"day": string,"spend": number
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_account_external_id": string,"campaign_id": string,"campaign_name"?: string,"currency": string,"day": string,"spend": number
                  }
                  Update: {
                    "ad_account_external_id"?: string,"campaign_id"?: string,"campaign_name"?: string,"currency"?: string,"day"?: string,"spend"?: number
                  }
                  Relationships: [
                    
                  ]
                },"allowed_emails": {
                  Row: {
                    "created_at": string,"email": string,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"role"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"role"?: string
                  }
                  Relationships: [
                    
                  ]
                },"api_keys": {
                  Row: {
                    "created_at": string,"id": string,"key_hash": string,"last_used_at": string | null,"name": string,"revoked_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"key_hash": string,"last_used_at"?: string | null,"name": string,"revoked_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"key_hash"?: string,"last_used_at"?: string | null,"name"?: string,"revoked_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"brevo_accounts": {
                  Row: {
                    "account_email": string | null,"account_name": string,"api_key_secret_id": string,"brand_id": string,"created_at": string,"id": string,"last_error": string | null,"last_synced_at": string | null,"plan_type": string | null,"status": string,"total_contacts": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_email"?: string | null,"account_name": string,"api_key_secret_id": string,"brand_id": string,"created_at"?: string,"id"?: string,"last_error"?: string | null,"last_synced_at"?: string | null,"plan_type"?: string | null,"status"?: string,"total_contacts"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "account_email"?: string | null,"account_name"?: string,"api_key_secret_id"?: string,"brand_id"?: string,"created_at"?: string,"id"?: string,"last_error"?: string | null,"last_synced_at"?: string | null,"plan_type"?: string | null,"status"?: string,"total_contacts"?: number | null,"updated_at"?: string
                  }
                  Relationships: []
                },"brevo_campaigns": {
                  Row: {
                    "brand_id": string,"brevo_account_id": string,"clickers": number,"complaints": number,"delivered_count": number,"external_id": number,"hard_bounces": number,"id": string,"name": string,"scheduled_at": string | null,"sent_at": string | null,"sent_count": number,"soft_bounces": number,"status": string,"subject": string,"synced_at": string,"trackable_views": number,"trackable_views_rate": number | null,"unique_clicks": number,"unique_views": number,"unsubscriptions": number
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"brevo_account_id": string,"clickers"?: number,"complaints"?: number,"delivered_count"?: number,"external_id": number,"hard_bounces"?: number,"id"?: string,"name": string,"scheduled_at"?: string | null,"sent_at"?: string | null,"sent_count"?: number,"soft_bounces"?: number,"status": string,"subject"?: string,"synced_at"?: string,"trackable_views"?: number,"trackable_views_rate"?: number | null,"unique_clicks"?: number,"unique_views"?: number,"unsubscriptions"?: number
                  }
                  Update: {
                    "brand_id"?: string,"brevo_account_id"?: string,"clickers"?: number,"complaints"?: number,"delivered_count"?: number,"external_id"?: number,"hard_bounces"?: number,"id"?: string,"name"?: string,"scheduled_at"?: string | null,"sent_at"?: string | null,"sent_count"?: number,"soft_bounces"?: number,"status"?: string,"subject"?: string,"synced_at"?: string,"trackable_views"?: number,"trackable_views_rate"?: number | null,"unique_clicks"?: number,"unique_views"?: number,"unsubscriptions"?: number
                  }
                  Relationships: []
                },"brands": {
                  Row: {
                    "auto_approve_claude": boolean,"auto_replies_enabled": boolean,"auto_reply_block_words": (string)[],"color": string,"created_at": string,"id": string,"logo_path": string | null,"name": string,"notion_calendar_id": string | null,"team_share": boolean,"timezone": string,"voice_guide": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_approve_claude"?: boolean,"auto_replies_enabled"?: boolean,"auto_reply_block_words"?: (string)[],"color"?: string,"created_at"?: string,"id"?: string,"logo_path"?: string | null,"name": string,"notion_calendar_id"?: string | null,"team_share"?: boolean,"timezone"?: string,"voice_guide"?: string
                  }
                  Update: {
                    "auto_approve_claude"?: boolean,"auto_replies_enabled"?: boolean,"auto_reply_block_words"?: (string)[],"color"?: string,"created_at"?: string,"id"?: string,"logo_path"?: string | null,"name"?: string,"notion_calendar_id"?: string | null,"team_share"?: boolean,"timezone"?: string,"voice_guide"?: string
                  }
                  Relationships: [
                    
                  ]
                },"campaigns": {
                  Row: {
                    "brand_id": string,"budget_mxn": number | null,"color": string | null,"created_at": string,"created_by": string | null,"ends_on": string,"id": string,"name": string,"notes": string,"objective": string,"starts_on": string,"status": Database["public"]['Enums']["campaign_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"budget_mxn"?: number | null,"color"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_on": string,"id"?: string,"name": string,"notes"?: string,"objective"?: string,"starts_on": string,"status"?: Database["public"]['Enums']["campaign_status"],"updated_at"?: string
                  }
                  Update: {
                    "brand_id"?: string,"budget_mxn"?: number | null,"color"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_on"?: string,"id"?: string,"name"?: string,"notes"?: string,"objective"?: string,"starts_on"?: string,"status"?: Database["public"]['Enums']["campaign_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "campaigns_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"checklist_items": {
                  Row: {
                    "activity_id": string | null,"ad_plan_id": string | null,"assignee": string | null,"campaign_id": string | null,"created_at": string,"done": boolean,"id": string,"position": number,"text": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_id"?: string | null,"ad_plan_id"?: string | null,"assignee"?: string | null,"campaign_id"?: string | null,"created_at"?: string,"done"?: boolean,"id"?: string,"position"?: number,"text": string
                  }
                  Update: {
                    "activity_id"?: string | null,"ad_plan_id"?: string | null,"assignee"?: string | null,"campaign_id"?: string | null,"created_at"?: string,"done"?: boolean,"id"?: string,"position"?: number,"text"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "checklist_items_activity_id_fkey"
      columns: ["activity_id"]
isOneToOne: false
      referencedRelation: "activities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checklist_items_ad_plan_id_fkey"
      columns: ["ad_plan_id"]
isOneToOne: false
      referencedRelation: "ad_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checklist_items_assignee_fkey"
      columns: ["assignee"]
isOneToOne: false
      referencedRelation: "allowed_emails"
      referencedColumns: ["email"]
    },{
      foreignKeyName: "checklist_items_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id"]
    }
                  ]
                },"claude_actions": {
                  Row: {
                    "args": NonNullable<Json>,"brand_id": string | null,"client_id": string | null,"created_at": string,"entity": string | null,"error": string | null,"id": number,"result": string,"tool": string,"user_email": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "args"?: NonNullable<Json>,"brand_id"?: string | null,"client_id"?: string | null,"created_at"?: string,"entity"?: string | null,"error"?: string | null,"id"?: never,"result": string,"tool": string,"user_email"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "args"?: NonNullable<Json>,"brand_id"?: string | null,"client_id"?: string | null,"created_at"?: string,"entity"?: string | null,"error"?: string | null,"id"?: never,"result"?: string,"tool"?: string,"user_email"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "claude_actions_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"claude_confirmations": {
                  Row: {
                    "action": string,"client_id": string,"comment_id": string | null,"created_at": string,"dm_conversation_id": string | null,"expires_at": string,"fingerprint": string | null,"id": string,"items": Json | null,"post_id": string | null,"reply_text": string | null,"scheduled_at": string | null,"target_ids": (string)[] | null,"used_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"client_id": string,"comment_id"?: string | null,"created_at"?: string,"dm_conversation_id"?: string | null,"expires_at"?: string,"fingerprint"?: string | null,"id"?: string,"items"?: Json | null,"post_id"?: string | null,"reply_text"?: string | null,"scheduled_at"?: string | null,"target_ids"?: (string)[] | null,"used_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "action"?: string,"client_id"?: string,"comment_id"?: string | null,"created_at"?: string,"dm_conversation_id"?: string | null,"expires_at"?: string,"fingerprint"?: string | null,"id"?: string,"items"?: Json | null,"post_id"?: string | null,"reply_text"?: string | null,"scheduled_at"?: string | null,"target_ids"?: (string)[] | null,"used_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "claude_confirmations_comment_id_fkey"
      columns: ["comment_id"]
isOneToOne: false
      referencedRelation: "post_comments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "claude_confirmations_comment_id_fkey"
      columns: ["comment_id"]
isOneToOne: false
      referencedRelation: "telegram_pending_comments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "claude_confirmations_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    }
                  ]
                },"dm_conversations": {
                  Row: {
                    "brand_id": string,"created_at": string,"external_thread_id": string | null,"id": string,"last_inbound_at": string | null,"last_message_at": string,"last_message_preview": string,"network": string,"participant_id": string,"participant_name": string | null,"social_account_id": string,"status": string,"unread_count": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"external_thread_id"?: string | null,"id"?: string,"last_inbound_at"?: string | null,"last_message_at": string,"last_message_preview"?: string,"network": string,"participant_id": string,"participant_name"?: string | null,"social_account_id": string,"status"?: string,"unread_count"?: number,"updated_at"?: string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"external_thread_id"?: string | null,"id"?: string,"last_inbound_at"?: string | null,"last_message_at"?: string,"last_message_preview"?: string,"network"?: string,"participant_id"?: string,"participant_name"?: string | null,"social_account_id"?: string,"status"?: string,"unread_count"?: number,"updated_at"?: string
                  }
                  Relationships: []
                },"dm_messages": {
                  Row: {
                    "attachment_type": string | null,"brand_id": string,"conversation_id": string,"created_at": string,"direction": string,"external_message_id": string,"id": string,"sender_id": string | null,"sent_at": string,"sent_by": string | null,"social_account_id": string,"text": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_type"?: string | null,"brand_id": string,"conversation_id": string,"created_at"?: string,"direction": string,"external_message_id": string,"id"?: string,"sender_id"?: string | null,"sent_at": string,"sent_by"?: string | null,"social_account_id": string,"text"?: string
                  }
                  Update: {
                    "attachment_type"?: string | null,"brand_id": string,"conversation_id": string,"created_at"?: string,"direction"?: string,"external_message_id"?: string,"id"?: string,"sender_id"?: string | null,"sent_at"?: string,"sent_by"?: string | null,"social_account_id"?: string,"text"?: string
                  }
                  Relationships: []
                },"comment_posts": {
                  Row: {
                    "ad_checked_at": string | null,"ad_name": string | null,"ad_seen_at": string | null,"ad_unreadable_until": string | null,"brand_id": string,"caption": string,"comments_read_at": string | null,"external_post_id": string,"is_ad": boolean,"permalink": string | null,"published_at": string,"seen_count": number | null,"social_account_id": string,"thumbnail_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_checked_at"?: string | null,"ad_name"?: string | null,"ad_seen_at"?: string | null,"ad_unreadable_until"?: string | null,"brand_id": string,"caption"?: string,"comments_read_at"?: string | null,"external_post_id": string,"is_ad"?: boolean,"permalink"?: string | null,"published_at": string,"seen_count"?: number | null,"social_account_id": string,"thumbnail_url"?: string | null
                  }
                  Update: {
                    "ad_checked_at"?: string | null,"ad_name"?: string | null,"ad_seen_at"?: string | null,"ad_unreadable_until"?: string | null,"brand_id"?: string,"caption"?: string,"comments_read_at"?: string | null,"external_post_id"?: string,"is_ad"?: boolean,"permalink"?: string | null,"published_at"?: string,"seen_count"?: number | null,"social_account_id"?: string,"thumbnail_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "comment_posts_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comment_posts_social_account_id_brand_id_fkey"
      columns: ["social_account_id","brand_id"]
isOneToOne: false
      referencedRelation: "social_accounts"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"comment_rules": {
                  Row: {
                    "brand_id": string,"created_at": string,"created_by": string | null,"dm_buttons": NonNullable<Json>,"dm_enabled": boolean,"dm_text": string | null,"enabled": boolean,"enabled_at": string | null,"id": string,"keywords": (string)[],"last_sent_at": string | null,"max_length": number | null,"name": string,"networks": (string)[] | null,"next_reply": number,"origin": string,"position": number,"post_keys": (string)[] | null,"replies": (string)[],"sent_count": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"created_by"?: string | null,"dm_buttons"?: NonNullable<Json>,"dm_enabled"?: boolean,"dm_text"?: string | null,"enabled"?: boolean,"enabled_at"?: string | null,"id"?: string,"keywords": (string)[],"last_sent_at"?: string | null,"max_length"?: number | null,"name": string,"networks"?: (string)[] | null,"next_reply"?: number,"origin"?: string,"position"?: number,"post_keys"?: (string)[] | null,"replies": (string)[],"sent_count"?: number,"updated_at"?: string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"created_by"?: string | null,"dm_buttons"?: NonNullable<Json>,"dm_enabled"?: boolean,"dm_text"?: string | null,"enabled"?: boolean,"enabled_at"?: string | null,"id"?: string,"keywords"?: (string)[],"last_sent_at"?: string | null,"max_length"?: number | null,"name"?: string,"networks"?: (string)[] | null,"next_reply"?: number,"origin"?: string,"position"?: number,"post_keys"?: (string)[] | null,"replies"?: (string)[],"sent_count"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comment_rules_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"ig_dm_events": {
                  Row: {
                    "brand_id": string,"created_at": string,"dm_buttons": Json | null,"dm_claimed_at": string | null,"dm_error": string | null,"dm_queued_at": string | null,"dm_sent_at": string | null,"dm_state": string | null,"dm_text": string | null,"event_at": string,"external_message_id": string,"id": string,"rule_id": string | null,"sender_igsid": string,"social_account_id": string,"story_external_id": string | null,"text": string,"trigger_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"dm_buttons"?: Json | null,"dm_claimed_at"?: string | null,"dm_error"?: string | null,"dm_queued_at"?: string | null,"dm_sent_at"?: string | null,"dm_state"?: string | null,"dm_text"?: string | null,"event_at": string,"external_message_id": string,"id"?: string,"rule_id"?: string | null,"sender_igsid": string,"social_account_id": string,"story_external_id"?: string | null,"text"?: string,"trigger_type": string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"dm_buttons"?: Json | null,"dm_claimed_at"?: string | null,"dm_error"?: string | null,"dm_queued_at"?: string | null,"dm_sent_at"?: string | null,"dm_state"?: string | null,"dm_text"?: string | null,"event_at"?: string,"external_message_id"?: string,"id"?: string,"rule_id"?: string | null,"sender_igsid"?: string,"social_account_id"?: string,"story_external_id"?: string | null,"text"?: string,"trigger_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ig_dm_events_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ig_dm_events_rule_id_fkey"
      columns: ["rule_id"]
isOneToOne: false
      referencedRelation: "ig_story_rules"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ig_dm_events_social_account_id_fkey"
      columns: ["social_account_id"]
isOneToOne: false
      referencedRelation: "social_accounts"
      referencedColumns: ["id"]
    }
                  ]
                },"ig_story_rules": {
                  Row: {
                    "brand_id": string,"created_at": string,"created_by": string | null,"dm_buttons": NonNullable<Json>,"dm_text": string,"enabled": boolean,"enabled_at": string | null,"id": string,"keywords": (string)[] | null,"last_sent_at": string | null,"name": string,"position": number,"sent_count": number,"trigger_type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"created_by"?: string | null,"dm_buttons"?: NonNullable<Json>,"dm_text": string,"enabled"?: boolean,"enabled_at"?: string | null,"id"?: string,"keywords"?: (string)[] | null,"last_sent_at"?: string | null,"name": string,"position"?: number,"sent_count"?: number,"trigger_type": string,"updated_at"?: string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"created_by"?: string | null,"dm_buttons"?: NonNullable<Json>,"dm_text"?: string,"enabled"?: boolean,"enabled_at"?: string | null,"id"?: string,"keywords"?: (string)[] | null,"last_sent_at"?: string | null,"name"?: string,"position"?: number,"sent_count"?: number,"trigger_type"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ig_story_rules_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"media_assets": {
                  Row: {
                    "brand_id": string,"created_at": string,"duration_sec": number | null,"height": number | null,"id": string,"kind": Database["public"]['Enums']["media_kind"],"mime": string,"next_probe_at": string,"probe_attempts": number,"probe_error": string | null,"probed_at": string | null,"publish_mime": string | null,"publish_path": string | null,"publish_size_bytes": number | null,"purged_at": string | null,"size_bytes": number,"storage_path": string,"thumbnail_path": string | null,"upload_id": string | null,"uploaded_at": string | null,"video_codec": string | null,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"duration_sec"?: number | null,"height"?: number | null,"id"?: string,"kind": Database["public"]['Enums']["media_kind"],"mime": string,"next_probe_at"?: string,"probe_attempts"?: number,"probe_error"?: string | null,"probed_at"?: string | null,"publish_mime"?: string | null,"publish_path"?: string | null,"publish_size_bytes"?: number | null,"purged_at"?: string | null,"size_bytes": number,"storage_path": string,"thumbnail_path"?: string | null,"upload_id"?: string | null,"uploaded_at"?: string | null,"video_codec"?: string | null,"width"?: number | null
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"duration_sec"?: number | null,"height"?: number | null,"id"?: string,"kind"?: Database["public"]['Enums']["media_kind"],"mime"?: string,"next_probe_at"?: string,"probe_attempts"?: number,"probe_error"?: string | null,"probed_at"?: string | null,"publish_mime"?: string | null,"publish_path"?: string | null,"publish_size_bytes"?: number | null,"purged_at"?: string | null,"size_bytes"?: number,"storage_path"?: string,"thumbnail_path"?: string | null,"upload_id"?: string | null,"uploaded_at"?: string | null,"video_codec"?: string | null,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "media_assets_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_settings": {
                  Row: {
                    "linked_at": string | null,"notify_on": Database["public"]['Enums']["notify_on"],"telegram_chat_id": number | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "linked_at"?: string | null,"notify_on"?: Database["public"]['Enums']["notify_on"],"telegram_chat_id"?: number | null,"user_id": string
                  }
                  Update: {
                    "linked_at"?: string | null,"notify_on"?: Database["public"]['Enums']["notify_on"],"telegram_chat_id"?: number | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications_sent": {
                  Row: {
                    "entity": string,"kind": string,"sent_at": string,"threshold": number
                  }
                  ComputedFields: never
                  Insert: {
                    "entity": string,"kind": string,"sent_at"?: string,"threshold"?: number
                  }
                  Update: {
                    "entity"?: string,"kind"?: string,"sent_at"?: string,"threshold"?: number
                  }
                  Relationships: [
                    
                  ]
                },"oauth_sessions": {
                  Row: {
                    "brand_id": string,"created_at": string,"created_by": string,"expires_at": string,"id": string,"network": Database["public"]['Enums']["network"],"user_token_expires_at": string | null,"user_token_secret_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"created_by": string,"expires_at"?: string,"id"?: string,"network": Database["public"]['Enums']["network"],"user_token_expires_at"?: string | null,"user_token_secret_id": string
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"created_by"?: string,"expires_at"?: string,"id"?: string,"network"?: Database["public"]['Enums']["network"],"user_token_expires_at"?: string | null,"user_token_secret_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "oauth_sessions_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"pauta_campaigns": {
                  Row: {
                    "ad_account_external_id": string,"campaign_id": string,"pauta_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ad_account_external_id": string,"campaign_id": string,"pauta_id": string
                  }
                  Update: {
                    "ad_account_external_id"?: string,"campaign_id"?: string,"pauta_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pauta_campaigns_pauta_id_fkey"
      columns: ["pauta_id"]
isOneToOne: false
      referencedRelation: "pauta_costs"
      referencedColumns: ["pauta_id"]
    },{
      foreignKeyName: "pauta_campaigns_pauta_id_fkey"
      columns: ["pauta_id"]
isOneToOne: false
      referencedRelation: "pautas"
      referencedColumns: ["id"]
    }
                  ]
                },"pautas": {
                  Row: {
                    "brand_id": string | null,"budget": number | null,"budget_changed_at": string | null,"cancelled": boolean,"commission_pct": number | null,"created_at": string,"created_by": string | null,"ends_on": string | null,"id": string,"imported": boolean,"internal": boolean,"legacy_client": string | null,"manual_cost": number | null,"name": string,"paid": boolean,"paid_on": string | null,"platform": string,"price": number,"spend_synced_at": string | null,"starts_on": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id"?: string | null,"budget"?: number | null,"budget_changed_at"?: string | null,"cancelled"?: boolean,"commission_pct"?: number | null,"created_at"?: string,"created_by"?: string | null,"ends_on"?: string | null,"id"?: string,"imported"?: boolean,"internal"?: boolean,"legacy_client"?: string | null,"manual_cost"?: number | null,"name": string,"paid"?: boolean,"paid_on"?: string | null,"platform": string,"price": number,"spend_synced_at"?: string | null,"starts_on"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "brand_id"?: string | null,"budget"?: number | null,"budget_changed_at"?: string | null,"cancelled"?: boolean,"commission_pct"?: number | null,"created_at"?: string,"created_by"?: string | null,"ends_on"?: string | null,"id"?: string,"imported"?: boolean,"internal"?: boolean,"legacy_client"?: string | null,"manual_cost"?: number | null,"name"?: string,"paid"?: boolean,"paid_on"?: string | null,"platform"?: string,"price"?: number,"spend_synced_at"?: string | null,"starts_on"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pautas_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"post_comments": {
                  Row: {
                    "author_name": string | null,"auto_claimed_at": string | null,"auto_error": string | null,"auto_queued_at": string | null,"auto_reply_text": string | null,"auto_rule_id": string | null,"auto_state": string | null,"brand_id": string,"commented_at": string,"dm_buttons": Json | null,"dm_claimed_at": string | null,"dm_error": string | null,"dm_queued_at": string | null,"dm_sent_at": string | null,"dm_state": string | null,"dm_text": string | null,"external_comment_id": string,"external_post_id": string,"id": string,"is_own": boolean,"notified_at": string | null,"parent_external_id": string | null,"replied_at": string | null,"replied_by": string | null,"reply_claimed_at": string | null,"social_account_id": string,"status": string,"synced_at": string,"text": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_name"?: string | null,"auto_claimed_at"?: string | null,"auto_error"?: string | null,"auto_queued_at"?: string | null,"auto_reply_text"?: string | null,"auto_rule_id"?: string | null,"auto_state"?: string | null,"brand_id": string,"commented_at": string,"dm_buttons"?: Json | null,"dm_claimed_at"?: string | null,"dm_error"?: string | null,"dm_queued_at"?: string | null,"dm_sent_at"?: string | null,"dm_state"?: string | null,"dm_text"?: string | null,"external_comment_id": string,"external_post_id": string,"id"?: string,"is_own"?: boolean,"notified_at"?: string | null,"parent_external_id"?: string | null,"replied_at"?: string | null,"replied_by"?: string | null,"reply_claimed_at"?: string | null,"social_account_id": string,"status"?: string,"synced_at"?: string,"text"?: string
                  }
                  Update: {
                    "author_name"?: string | null,"auto_claimed_at"?: string | null,"auto_error"?: string | null,"auto_queued_at"?: string | null,"auto_reply_text"?: string | null,"auto_rule_id"?: string | null,"auto_state"?: string | null,"brand_id"?: string,"commented_at"?: string,"dm_buttons"?: Json | null,"dm_claimed_at"?: string | null,"dm_error"?: string | null,"dm_queued_at"?: string | null,"dm_sent_at"?: string | null,"dm_state"?: string | null,"dm_text"?: string | null,"external_comment_id"?: string,"external_post_id"?: string,"id"?: string,"is_own"?: boolean,"notified_at"?: string | null,"parent_external_id"?: string | null,"replied_at"?: string | null,"replied_by"?: string | null,"reply_claimed_at"?: string | null,"social_account_id"?: string,"status"?: string,"synced_at"?: string,"text"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_comments_auto_rule_id_fkey"
      columns: ["auto_rule_id"]
isOneToOne: false
      referencedRelation: "comment_rules"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_comments_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_comments_social_account_id_brand_id_fkey"
      columns: ["social_account_id","brand_id"]
isOneToOne: false
      referencedRelation: "social_accounts"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"post_stats": {
                  Row: {
                    "avg_watch_ms": number | null,"brand_id": string,"caption": string,"clicks": number | null,"comments": number | null,"completion_rate": number | null,"external_post_id": string,"id": string,"likes": number | null,"media_type": string | null,"permalink": string | null,"published_at": string,"reach": number | null,"removed_at": string | null,"retention": Json | null,"saves": number | null,"shares": number | null,"social_account_id": string,"synced_at": string,"thumbnail_url": string | null,"views": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "avg_watch_ms"?: number | null,"brand_id": string,"caption"?: string,"clicks"?: number | null,"comments"?: number | null,"completion_rate"?: number | null,"external_post_id": string,"id"?: string,"likes"?: number | null,"media_type"?: string | null,"permalink"?: string | null,"published_at": string,"reach"?: number | null,"removed_at"?: string | null,"retention"?: Json | null,"saves"?: number | null,"shares"?: number | null,"social_account_id": string,"synced_at"?: string,"thumbnail_url"?: string | null,"views"?: number | null
                  }
                  Update: {
                    "avg_watch_ms"?: number | null,"brand_id"?: string,"caption"?: string,"clicks"?: number | null,"comments"?: number | null,"completion_rate"?: number | null,"external_post_id"?: string,"id"?: string,"likes"?: number | null,"media_type"?: string | null,"permalink"?: string | null,"published_at"?: string,"reach"?: number | null,"removed_at"?: string | null,"retention"?: Json | null,"saves"?: number | null,"shares"?: number | null,"social_account_id"?: string,"synced_at"?: string,"thumbnail_url"?: string | null,"views"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_stats_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_stats_social_account_id_brand_id_fkey"
      columns: ["social_account_id","brand_id"]
isOneToOne: false
      referencedRelation: "social_accounts"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"post_target_media": {
                  Row: {
                    "brand_id": string,"media_asset_id": string,"position": number,"post_target_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"media_asset_id": string,"position": number,"post_target_id": string
                  }
                  Update: {
                    "brand_id"?: string,"media_asset_id"?: string,"position"?: number,"post_target_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_target_media_asset_brand_fkey"
      columns: ["media_asset_id","brand_id"]
isOneToOne: false
      referencedRelation: "media_assets"
      referencedColumns: ["id","brand_id"]
    },{
      foreignKeyName: "post_target_media_target_brand_fkey"
      columns: ["post_target_id","brand_id"]
isOneToOne: false
      referencedRelation: "post_targets"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"post_targets": {
                  Row: {
                    "attempts": number,"brand_id": string,"caption_override": string | null,"checkpoint": Json | null,"claim_count": number,"committed_at": string | null,"external_id": string | null,"format": Database["public"]['Enums']["target_format"],"id": string,"last_error": string | null,"lease_token": string | null,"next_attempt_at": string | null,"options": NonNullable<Json>,"permalink": string | null,"post_id": string,"published_at": string | null,"removal_attempts": number,"removal_requested_by": string | null,"removed_at": string | null,"removed_mode": string | null,"retry_requested_at": string | null,"social_account_id": string,"status": Database["public"]['Enums']["target_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"brand_id": string,"caption_override"?: string | null,"checkpoint"?: Json | null,"claim_count"?: number,"committed_at"?: string | null,"external_id"?: string | null,"format": Database["public"]['Enums']["target_format"],"id"?: string,"last_error"?: string | null,"lease_token"?: string | null,"next_attempt_at"?: string | null,"options"?: NonNullable<Json>,"permalink"?: string | null,"post_id": string,"published_at"?: string | null,"removal_attempts"?: number,"removal_requested_by"?: string | null,"removed_at"?: string | null,"removed_mode"?: string | null,"retry_requested_at"?: string | null,"social_account_id": string,"status"?: Database["public"]['Enums']["target_status"]
                  }
                  Update: {
                    "attempts"?: number,"brand_id"?: string,"caption_override"?: string | null,"checkpoint"?: Json | null,"claim_count"?: number,"committed_at"?: string | null,"external_id"?: string | null,"format"?: Database["public"]['Enums']["target_format"],"id"?: string,"last_error"?: string | null,"lease_token"?: string | null,"next_attempt_at"?: string | null,"options"?: NonNullable<Json>,"permalink"?: string | null,"post_id"?: string,"published_at"?: string | null,"removal_attempts"?: number,"removal_requested_by"?: string | null,"removed_at"?: string | null,"removed_mode"?: string | null,"retry_requested_at"?: string | null,"social_account_id"?: string,"status"?: Database["public"]['Enums']["target_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_targets_account_brand_fkey"
      columns: ["social_account_id","brand_id"]
isOneToOne: false
      referencedRelation: "social_accounts"
      referencedColumns: ["id","brand_id"]
    },{
      foreignKeyName: "post_targets_post_brand_fkey"
      columns: ["post_id","brand_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"post_view_baselines": {
                  Row: {
                    "entity": string,"set_at": string,"views": number
                  }
                  ComputedFields: never
                  Insert: {
                    "entity": string,"set_at"?: string,"views": number
                  }
                  Update: {
                    "entity"?: string,"set_at"?: string,"views"?: number
                  }
                  Relationships: [
                    
                  ]
                },"posts": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"base_caption": string,"brand_id": string,"campaign_id": string | null,"created_at": string,"created_by": string | null,"deleted_at": string | null,"deleted_by": string | null,"id": string,"notion_page_id": string | null,"notion_synced_at": string | null,"scheduled_at": string | null,"source": Database["public"]['Enums']["post_source"],"title": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"base_caption"?: string,"brand_id": string,"campaign_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"notion_page_id"?: string | null,"notion_synced_at"?: string | null,"scheduled_at"?: string | null,"source"?: Database["public"]['Enums']["post_source"],"title"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"base_caption"?: string,"brand_id"?: string,"campaign_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"deleted_by"?: string | null,"id"?: string,"notion_page_id"?: string | null,"notion_synced_at"?: string | null,"scheduled_at"?: string | null,"source"?: Database["public"]['Enums']["post_source"],"title"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "posts_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "posts_campaign_fk"
      columns: ["campaign_id","brand_id"]
isOneToOne: false
      referencedRelation: "campaigns"
      referencedColumns: ["id","brand_id"]
    }
                  ]
                },"publish_events": {
                  Row: {
                    "attempt": number,"created_at": string,"id": number,"post_target_id": string,"request_summary": Json | null,"response": Json | null,"result_kind": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt": number,"created_at"?: string,"id"?: never,"post_target_id": string,"request_summary"?: Json | null,"response"?: Json | null,"result_kind": string
                  }
                  Update: {
                    "attempt"?: number,"created_at"?: string,"id"?: never,"post_target_id"?: string,"request_summary"?: Json | null,"response"?: Json | null,"result_kind"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "publish_events_post_target_id_fkey"
      columns: ["post_target_id"]
isOneToOne: false
      referencedRelation: "post_targets"
      referencedColumns: ["id"]
    }
                  ]
                },"social_accounts": {
                  Row: {
                    "access_token_secret_id": string | null,"avatar_url": string | null,"brand_id": string,"comments_error": string | null,"comments_synced_at": string | null,"created_at": string,"display_name": string,"external_id": string,"id": string,"meta": NonNullable<Json>,"network": Database["public"]['Enums']["network"],"quota_high_until": string | null,"refresh_token_secret_id": string | null,"scopes": (string)[],"stats_error": string | null,"stats_full_synced_at": string | null,"stats_synced_at": string | null,"status": Database["public"]['Enums']["account_status"],"token_expires_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access_token_secret_id"?: string | null,"avatar_url"?: string | null,"brand_id": string,"comments_error"?: string | null,"comments_synced_at"?: string | null,"created_at"?: string,"display_name": string,"external_id": string,"id"?: string,"meta"?: NonNullable<Json>,"network": Database["public"]['Enums']["network"],"quota_high_until"?: string | null,"refresh_token_secret_id"?: string | null,"scopes"?: (string)[],"stats_error"?: string | null,"stats_full_synced_at"?: string | null,"stats_synced_at"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"token_expires_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "access_token_secret_id"?: string | null,"avatar_url"?: string | null,"brand_id"?: string,"comments_error"?: string | null,"comments_synced_at"?: string | null,"created_at"?: string,"display_name"?: string,"external_id"?: string,"id"?: string,"meta"?: NonNullable<Json>,"network"?: Database["public"]['Enums']["network"],"quota_high_until"?: string | null,"refresh_token_secret_id"?: string | null,"scopes"?: (string)[],"stats_error"?: string | null,"stats_full_synced_at"?: string | null,"stats_synced_at"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"token_expires_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "social_accounts_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    }
                  ]
                },"team_profiles": {
                  Row: {
                    "display_name": string,"email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "display_name": string,"email": string
                  }
                  Update: {
                    "display_name"?: string,"email"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "team_profiles_email_fkey"
      columns: ["email"]
isOneToOne: true
      referencedRelation: "allowed_emails"
      referencedColumns: ["email"]
    }
                  ]
                },"ig_story_insights": {
                  Row: {
                    "brand_id": string,"created_at": string,"exits": number | null,"external_story_id": string,"id": string,"media_type": string | null,"published_at": string | null,"reach": number | null,"replies": number | null,"social_account_id": string,"source": string,"synced_at": string,"taps_back": number | null,"taps_forward": number | null,"thumbnail_url": string | null,"views": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_id": string,"created_at"?: string,"exits"?: number | null,"external_story_id": string,"id"?: string,"media_type"?: string | null,"published_at"?: string | null,"reach"?: number | null,"replies"?: number | null,"social_account_id": string,"source"?: string,"synced_at"?: string,"taps_back"?: number | null,"taps_forward"?: number | null,"thumbnail_url"?: string | null,"views"?: number | null
                  }
                  Update: {
                    "brand_id"?: string,"created_at"?: string,"exits"?: number | null,"external_story_id"?: string,"id"?: string,"media_type"?: string | null,"published_at"?: string | null,"reach"?: number | null,"replies"?: number | null,"social_account_id"?: string,"source"?: string,"synced_at"?: string,"taps_back"?: number | null,"taps_forward"?: number | null,"thumbnail_url"?: string | null,"views"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ig_story_insights_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ig_story_insights_social_account_id_fkey"
      columns: ["social_account_id"]
isOneToOne: false
      referencedRelation: "social_accounts"
      referencedColumns: ["id"]
    }
                  ]
                },"meta_app_quota": {
                  Row: {
                    "call_count": number,"id": number,"peak_pct": number,"total_cputime": number,"total_time": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "call_count"?: number,"id"?: number,"peak_pct"?: number,"total_cputime"?: number,"total_time"?: number,"updated_at"?: string
                  }
                  Update: {
                    "call_count"?: number,"id"?: number,"peak_pct"?: number,"total_cputime"?: number,"total_time"?: number,"updated_at"?: string
                  }
                  Relationships: []
                },"worker_heartbeat": {
                  Row: {
                    "down_alerted_at": string | null,"id": number,"last_tick_at": string,"resumed_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "down_alerted_at"?: string | null,"id"?: number,"last_tick_at"?: string,"resumed_at"?: string | null
                  }
                  Update: {
                    "down_alerted_at"?: string | null,"id"?: number,"last_tick_at"?: string,"resumed_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "pauta_costs": {
                  Row: {
                    "campaigns": number | null,"cost": number | null,"currency": string | null,"meta_spend": number | null,"pauta_id": string,"running": boolean | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"telegram_pending_comments": {
                  Row: {
                    "account": string,"ad_name": string | null,"author_name": string | null,"auto_state": string | null,"brand": string | null,"commented_at": string,"entity": string | null,"external_id": string,"id": string,"network": string | null,"text": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"telegram_pending_milestones": {
                  Row: {
                    "account": string,"brand": string | null,"entity": string | null,"external_id": string,"network": string | null,"permalink": string | null,"published_at": string,"saves": number | null,"shares": number | null,"threshold": number | null,"views": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"telegram_pending_reconnects": {
                  Row: {
                    "account": string,"brand": string | null,"entity": string | null,"external_id": string,"network": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"telegram_pending_resurgences": {
                  Row: {
                    "account": string,"brand": string | null,"entity": string | null,"external_id": string,"gained": number | null,"network": string | null,"permalink": string | null,"published_at": string,"since": string,"threshold": number,"views": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"telegram_pending_targets": {
                  Row: {
                    "account": string,"brand": string,"entity": string | null,"kind": string | null,"last_error": string | null,"network": string | null,"permalink": string | null,"post_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"telegram_pending_team_shares": {
                  Row: {
                    "brand": string,"caption": string,"entity": string | null,"links": Json | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "account_removal_mode":
{ Args: { "p_account_id": string }; Returns: string
                           },
"add_team_member":
{ Args: { "p_email": string,"p_name"?: string,"p_role"?: string }; Returns: undefined
                           },
"approve_post":
{ Args: { "p_post_id": string }; Returns: undefined
                           },
"approve_post_as":
{ Args: { "p_actor": string,"p_post_id": string }; Returns: undefined
                           },
"assert_post_editable":
{ Args: { "p_post_id": string }; Returns: undefined
                           },
"assert_post_publishable":
{ Args: { "p_post_id": string }; Returns: undefined
                           },
"claim_auto_replies":
{ Args: { "p_limit": number }; Returns: {
              "auto_reply_text": string,"auto_rule_id": string,"id": string
            }[]
                           },
"claim_comment_dms":
{ Args: { "p_limit": number }; Returns: {
              "auto_rule_id": string,"dm_buttons": Json,"dm_text": string,"external_comment_id": string,"id": string,"social_account_id": string
            }[]
                           },
"claim_due_targets":
{ Args: { "p_grace"?: string,"p_lease"?: string,"p_limit": number,"p_max_claims"?: number,"p_retry_window"?: string }; Returns: {
              "attempts": number,
"brand_id": string,
"caption_override": string | null,
"checkpoint": Json | null,
"claim_count": number,
"committed_at": string | null,
"external_id": string | null,
"format": Database["public"]['Enums']["target_format"],
"id": string,
"last_error": string | null,
"lease_token": string | null,
"next_attempt_at": string | null,
"options": NonNullable<Json>,
"permalink": string | null,
"post_id": string,
"published_at": string | null,
"removal_attempts": number,
"removal_requested_by": string | null,
"removed_at": string | null,
"removed_mode": string | null,
"retry_requested_at": string | null,
"social_account_id": string,
"status": Database["public"]['Enums']["target_status"]
            }[]
                          SetofOptions: {
        from: "*"
        to: "post_targets"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_media_to_probe":
{ Args: { "p_lease"?: string,"p_limit": number,"p_max_attempts"?: number }; Returns: {
              "id": string,"kind": Database["public"]['Enums']["media_kind"],"mime": string,"probe_attempts": number,"size_bytes": number,"storage_path": string
            }[]
                           },
"claim_removals":
{ Args: { "p_limit": number }; Returns: {
              "external_id": string,"id": string,"post_id": string,"removal_attempts": number,"social_account_id": string
            }[]
                           },
"claim_story_dms":
{ Args: { "p_limit": number }; Returns: {
              "dm_buttons": Json,"dm_text": string,"id": string,"rule_id": string,"sender_igsid": string,"social_account_id": string
            }[]
                           },
"confirm_action":
{ Args: { "p_confirmation_id": string }; Returns: Json
                           },
"count_new_comments":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"expire_overdue_targets":
{ Args: { "p_grace"?: string,"p_retry_window"?: string }; Returns: {
              "attempts": number,
"brand_id": string,
"caption_override": string | null,
"checkpoint": Json | null,
"claim_count": number,
"committed_at": string | null,
"external_id": string | null,
"format": Database["public"]['Enums']["target_format"],
"id": string,
"last_error": string | null,
"lease_token": string | null,
"next_attempt_at": string | null,
"options": NonNullable<Json>,
"permalink": string | null,
"post_id": string,
"published_at": string | null,
"removal_attempts": number,
"removal_requested_by": string | null,
"removed_at": string | null,
"removed_mode": string | null,
"retry_requested_at": string | null,
"social_account_id": string,
"status": Database["public"]['Enums']["target_status"]
            }[]
                          SetofOptions: {
        from: "*"
        to: "post_targets"
        isOneToOne: false
        isSetofReturn: true
      } },
"extend_lease":
{ Args: { "p_lease"?: string,"p_lease_token": string,"p_target_id": string }; Returns: boolean
                           },
"finish_auto_reply":
{ Args: { "p_comment_id": string,"p_error"?: string,"p_outcome": string }; Returns: undefined
                           },
"finish_comment_dm":
{ Args: { "p_comment_id": string,"p_error"?: string,"p_outcome": string }; Returns: undefined
                           },
"finish_removal":
{ Args: { "p_error"?: string,"p_outcome": string,"p_retry_sec"?: number,"p_target_id": string }; Returns: undefined
                           },
"finish_story_dm":
{ Args: { "p_error"?: string,"p_event_id": string,"p_outcome": string }; Returns: undefined
                           },
"import_notion_draft":
{ Args: { "p_base_caption": string,"p_brand_id": string,"p_notion_page_id": string,"p_scheduled_at": string,"p_targets": Json,"p_title": string }; Returns: string
                           },
"inbox_matching_posts":
{ Args: { "p_account_ids": (string)[],"p_limit": number,"p_origin": string,"p_status": string }; Returns: {
              "external_post_id": string
            }[]
                           },
"is_team_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_team_member":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_team_user":
{ Args: { "p_user": string }; Returns: boolean
                           },
"list_team":
{ Args: Record<PropertyKey, never>; Returns: {
              "display_name": string,"email": string,"joined": boolean,"role": string
            }[]
                           },
"set_team_member_role":
{ Args: { "p_email": string,"p_role": string }; Returns: undefined
                           },
"team_role":
{ Args: Record<PropertyKey, never>; Returns: string | null
                           },
"consume_dm_reply_confirmation":
{ Args: { "p_confirmation_id": string }; Returns: {
              "dm_conversation_id": string,"reply_text": string
            }[]
                           },
"count_new_dm_conversations":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"mark_dm_conversation_read":
{ Args: { "p_id": string }; Returns: undefined
                           },
"prepare_dm_reply_confirmation":
{ Args: { "p_conversation_id": string,"p_text": string }; Returns: string
                           },
"prepare_email_schedule_confirmation":
{ Args: { "p_payload": Json }; Returns: string
                           },
"consume_email_schedule_confirmation":
{ Args: { "p_confirmation_id": string }; Returns: Json
                           },
"mark_comment_read":
{ Args: { "p_id": string }; Returns: undefined
                           },
"mark_target_removed_as":
{ Args: { "p_actor": string,"p_mode": string,"p_target_id": string }; Returns: undefined
                           },
"mark_target_removed_manual":
{ Args: { "p_target_id": string }; Returns: undefined
                           },
"match_comment_rule":
{ Args: { "p_at": string,"p_brand_id": string,"p_is_ad": boolean,"p_network": string,"p_post_key": string,"p_preview"?: boolean,"p_text": string }; Returns: {
              "reason": string,"rule_id": string
            }[]
                           },
"match_ig_story_rule":
{ Args: { "p_at": string,"p_brand_id": string,"p_preview"?: boolean,"p_text": string,"p_trigger_type": string }; Returns: {
              "reason": string,"rule_id": string
            }[]
                           },
"media_storage_usage":
{ Args: Record<PropertyKey, never>; Returns: {
              "brand_id": string,"bytes": number,"files": number
            }[]
                           },
"move_comment_rule":
{ Args: { "p_rule_id": string,"p_up": boolean }; Returns: undefined
                           },
"move_draft":
{ Args: { "p_post_id": string,"p_scheduled_at": string }; Returns: undefined
                           },
"comment_matches_keyword":
{ Args: { "p_keyword": string,"p_norm_text": string }; Returns: boolean
                           },
"comment_word_matches":
{ Args: { "p_keyword": string,"p_token": string }; Returns: boolean
                           },
"normalize_comment_text":
{ Args: { "p_text": string }; Returns: string
                           },
"normalize_comment_words":
{ Args: { "p_words": (string)[] }; Returns: (string)[]
                           },
"pause_account":
{ Args: { "p_account_id": string,"p_lease_token": string,"p_message": string,"p_target_id": string }; Returns: boolean
                           },
"post_fingerprint":
{ Args: { "p_post_id": string }; Returns: string
                           },
"prepare_confirmation":
{ Args: { "p_action": string,"p_expected_fingerprint": string,"p_post_id": string,"p_scheduled_at"?: string }; Returns: string
                           },
"prepare_remove_confirmation":
{ Args: { "p_expected_fingerprint": string,"p_post_id": string,"p_target_ids": (string)[] }; Returns: string
                           },
"prepare_reply_confirmation":
{ Args: { "p_comment_id": string,"p_text": string }; Returns: string
                           },
"prepare_trash_confirmation":
{ Args: { "p_items": Json }; Returns: string
                           },
"purge_expired_oauth_sessions":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_post":
{ Args: { "p_post_id": string }; Returns: undefined
                           },
"purge_trash":
{ Args: { "p_days": number }; Returns: number
                           },
"purgeable_media":
{ Args: { "p_days": number,"p_limit"?: number }; Returns: {
              "id": string,"publish_path": string,"storage_path": string
            }[]
                           },
"read_post_fingerprint":
{ Args: { "p_post_id": string }; Returns: string
                           },
"removal_mode":
{ Args: { "p_network": string }; Returns: string
                           },
"remove_team_member":
{ Args: { "p_email": string }; Returns: undefined
                           },
"request_target_removal":
{ Args: { "p_target_id": string }; Returns: Json
                           },
"request_target_removal_as":
{ Args: { "p_actor": string,"p_target_id": string }; Returns: Json
                           },
"require_team_member":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"require_team_user":
{ Args: { "p_user": string }; Returns: undefined
                           },
"resolve_review":
{ Args: { "p_external_id"?: string,"p_permalink"?: string,"p_published": boolean,"p_target_id": string }; Returns: undefined
                           },
"resolve_review_as":
{ Args: { "p_actor": string,"p_external_id"?: string,"p_permalink"?: string,"p_published": boolean,"p_target_id": string }; Returns: undefined
                           },
"restore_post":
{ Args: { "p_post_id": string }; Returns: undefined
                           },
"resume_account_targets":
{ Args: { "p_account_id": string }; Returns: number
                           },
"retry_target":
{ Args: { "p_target_id": string }; Returns: undefined
                           },
"retry_target_as":
{ Args: { "p_actor": string,"p_target_id": string }; Returns: undefined
                           },
"save_claude_draft":
{ Args: { "p_base_caption": string,"p_brand_id": string,"p_post_id"?: string,"p_scheduled_at"?: string,"p_targets": Json,"p_title"?: string }; Returns: string
                           },
"save_pauta":
{ Args: { "p_campaigns": Json,"p_data": Json,"p_id": string }; Returns: string
                           },
"save_post_draft":
{ Args: { "p_base_caption": string,"p_brand_id": string,"p_post_id"?: string,"p_scheduled_at"?: string,"p_targets": Json }; Returns: string
                           },
"schedule_post":
{ Args: { "p_post_id": string }; Returns: undefined
                           },
"schedule_post_as":
{ Args: { "p_actor": string,"p_post_id": string }; Returns: undefined
                           },
"set_ad_campaign_cap":
{ Args: { "p_account": string,"p_campaign": string,"p_cap": number }; Returns: undefined
                           },
"set_post_campaign":
{ Args: { "p_campaign_id"?: string,"p_post_id": string }; Returns: undefined
                           },
"set_watchdog_telegram":
{ Args: { "p_chat_id": string,"p_token": string }; Returns: undefined
                           },
"target_overdue":
{ Args: { "p_attempts": number,"p_checkpoint": Json,"p_due": string,"p_grace": string,"p_retry_window": string,"p_status": Database["public"]['Enums']["target_status"] }; Returns: boolean
                           },
"telegram_brands":
{ Args: { "p_external_id": string,"p_network": Database["public"]['Enums']["network"] }; Returns: string
                           },
"telegram_configured":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"telegram_milestone":
{ Args: { "p_views": number }; Returns: number
                           },
"telegram_prepare":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"telegram_resurgence_baselines":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"trash_post":
{ Args: { "p_drafts_only"?: boolean,"p_post_id": string }; Returns: undefined
                           },
"trash_post_as":
{ Args: { "p_actor": string,"p_drafts_only"?: boolean,"p_post_id": string }; Returns: undefined
                           },
"unschedule_post":
{ Args: { "p_post_id": string }; Returns: undefined
                           },
"unschedule_post_as":
{ Args: { "p_actor": string,"p_post_id": string }; Returns: undefined
                           },
"validate_dm_payload":
{ Args: { "p_buttons": Json,"p_text": string }; Returns: Json
                           },
"vault_delete_secret":
{ Args: { "p_id": string }; Returns: undefined
                           },
"vault_read_secret":
{ Args: { "p_id": string }; Returns: string
                           },
"vault_store_secret":
{ Args: { "p_secret": string }; Returns: string
                           },
"watch_worker":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"watchdog_send":
{ Args: { "p_text": string }; Returns: undefined
                           },
"worker_beat":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           }
          }
          Enums: {
            "account_status": "active"|"needs_reconnect"|"disabled","activity_kind": "junta"|"grabacion"|"tarea","ad_account_status": "active"|"needs_reconnect","ad_budget_type": "daily"|"total","ad_objective": "awareness"|"traffic"|"engagement"|"leads"|"sales","ad_status": "planned"|"in_review"|"active"|"paused"|"finished","campaign_status": "planned"|"active"|"finished","media_kind": "image"|"video","network": "instagram"|"facebook"|"tiktok"|"youtube"|"linkedin","notify_on": "failures"|"failures_and_success","post_source": "panel"|"claude","recurrence": "none"|"daily"|"weekly"|"biweekly"|"monthly","target_format": "post"|"carousel"|"reel"|"story"|"video"|"short"|"photo_carousel","target_status": "draft"|"pending_approval"|"scheduled"|"publishing"|"published"|"failed"|"expired"|"paused"|"needs_review"|"removing"|"removed"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "account_status": ["active", "needs_reconnect", "disabled"],"activity_kind": ["junta", "grabacion", "tarea"],"ad_account_status": ["active", "needs_reconnect"],"ad_budget_type": ["daily", "total"],"ad_objective": ["awareness", "traffic", "engagement", "leads", "sales"],"ad_status": ["planned", "in_review", "active", "paused", "finished"],"campaign_status": ["planned", "active", "finished"],"media_kind": ["image", "video"],"network": ["instagram", "facebook", "tiktok", "youtube", "linkedin"],"notify_on": ["failures", "failures_and_success"],"post_source": ["panel", "claude"],"recurrence": ["none", "daily", "weekly", "biweekly", "monthly"],"target_format": ["post", "carousel", "reel", "story", "video", "short", "photo_carousel"],"target_status": ["draft", "pending_approval", "scheduled", "publishing", "published", "failed", "expired", "paused", "needs_review", "removing", "removed"]
          }
        }
} as const
