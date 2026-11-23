-- 001 基线：良策新媒体工作台完整表结构
-- 该文件可重复执行（全部 IF NOT EXISTS / 重复忽略），
-- 用于新机器首次建库，也用于老库补记录。

-- Name: file_attachment; Type: TYPE; Schema: public; Owner: -

DO $$ BEGIN
  CREATE TYPE public.file_attachment AS (
  	bucket_id text,
  	file_path text
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;


-- Name: user_profile; Type: TYPE; Schema: public; Owner: -

DO $$ BEGIN
  CREATE TYPE public.user_profile AS (
  	id text
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;




-- Name: account_documents; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.account_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    file_name character varying(255) NOT NULL,
    file_type character varying(50) DEFAULT 'other'::character varying NOT NULL,
    file_size integer DEFAULT 0 NOT NULL,
    file_url text,
    file_path text,
    bucket_id character varying(100),
    parsed_text text,
    parse_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    parse_error text,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: account_login_status; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.account_login_status (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid,
    platform character varying(20) DEFAULT 'douyin'::character varying NOT NULL,
    status character varying(20) DEFAULT 'unknown'::character varying NOT NULL,
    detected_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    remark text,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile,
    profile_dir character varying(255),
    check_requested boolean DEFAULT false NOT NULL
);


-- Name: account_posts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.account_posts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    platform character varying(20) NOT NULL,
    platform_post_id character varying(128) NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    content text DEFAULT ''::text NOT NULL,
    tags character varying(80)[] DEFAULT '{}'::character varying[] NOT NULL,
    cover_url text,
    published_at timestamp(6) with time zone,
    plays integer DEFAULT 0 NOT NULL,
    likes integer DEFAULT 0 NOT NULL,
    comments integer DEFAULT 0 NOT NULL,
    shares integer DEFAULT 0 NOT NULL,
    collects integer DEFAULT 0 NOT NULL,
    topic_id uuid,
    script_id uuid,
    link_status character varying(20) DEFAULT 'unlinked'::character varying NOT NULL,
    raw jsonb,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


-- Name: accounts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_name character varying(255) NOT NULL,
    monetization_type character varying(50) DEFAULT 'ecommerce'::character varying NOT NULL,
    platform character varying(50) DEFAULT 'douyin'::character varying NOT NULL,
    account_positioning text NOT NULL,
    content_category character varying(255) NOT NULL,
    content_type_focus character varying(100) NOT NULL,
    target_audience text NOT NULL,
    remark text NOT NULL,
    current_followers integer DEFAULT 0 NOT NULL,
    update_frequency character varying(100) NOT NULL,
    persona_style text NOT NULL,
    historical_hits text NOT NULL,
    competitor_accounts text NOT NULL,
    ai_topic_suggestions text NOT NULL,
    client_id uuid,
    recent_promotion_goals text NOT NULL,
    target_result text NOT NULL,
    client_thoughts text NOT NULL,
    compliance_taboos text NOT NULL,
    kb_summary jsonb DEFAULT '{}'::jsonb NOT NULL,
    kb_synced boolean DEFAULT false NOT NULL,
    kb_updated_at timestamp(6) with time zone,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: client_documents; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.client_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_id uuid NOT NULL,
    file_name character varying(255) NOT NULL,
    file_type character varying(50) DEFAULT 'other'::character varying NOT NULL,
    file_size integer DEFAULT 0 NOT NULL,
    file_url text,
    file_path text,
    bucket_id character varying(100),
    parsed_text text,
    parse_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    parse_error text,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: clients; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.clients (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_name character varying(255) NOT NULL,
    industry character varying(255) NOT NULL,
    business_product text NOT NULL,
    target_audience text NOT NULL,
    core_selling_points text NOT NULL,
    recent_promotion_goals text NOT NULL,
    budget_resources text NOT NULL,
    compliance_taboos text NOT NULL,
    contact_person character varying(255) NOT NULL,
    remark text NOT NULL,
    current_situation text NOT NULL,
    target_result text NOT NULL,
    client_thoughts text NOT NULL,
    kb_summary jsonb DEFAULT '{}'::jsonb NOT NULL,
    kb_synced boolean DEFAULT false NOT NULL,
    kb_updated_at timestamp(6) with time zone,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: content_plans; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.content_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    account_id uuid NOT NULL,
    stage_name character varying(255) NOT NULL,
    start_date date,
    end_date date,
    content_quota integer DEFAULT 0 NOT NULL,
    content_mix jsonb DEFAULT '[]'::jsonb NOT NULL,
    status character varying(50) DEFAULT 'pending'::character varying NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: editing_tasks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.editing_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    script_id uuid NOT NULL,
    account_id uuid NOT NULL,
    task_name character varying(255) NOT NULL,
    assignee character varying(255),
    deadline timestamp(6) with time zone,
    status character varying(50) DEFAULT 'pending'::character varying NOT NULL,
    remark text,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: feishu_config; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.feishu_config (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    app_id character varying(100) NOT NULL,
    app_secret character varying(255) NOT NULL,
    base_token character varying(100) NOT NULL,
    is_configured boolean DEFAULT false NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: materials; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.materials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    script_id uuid,
    topic_id uuid,
    account_id uuid NOT NULL,
    name character varying(255) NOT NULL,
    type character varying(50) DEFAULT 'image'::character varying NOT NULL,
    url text,
    description text,
    status character varying(50) DEFAULT 'pending'::character varying NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: plan_conversation_messages; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.plan_conversation_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    role character varying(20) NOT NULL,
    content text NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: planning_doc_conversation_messages; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.planning_doc_conversation_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    planning_id uuid NOT NULL,
    role character varying(20) NOT NULL,
    content text NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: planning_documents; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.planning_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    account_id uuid NOT NULL,
    title character varying(255) NOT NULL,
    summary text NOT NULL,
    publish_rhythm jsonb DEFAULT '{}'::jsonb NOT NULL,
    stage_plans jsonb DEFAULT '[]'::jsonb NOT NULL,
    content_calendar text NOT NULL,
    topic_quotas jsonb DEFAULT '[]'::jsonb NOT NULL,
    pending_items text NOT NULL,
    execution_notes text NOT NULL,
    status character varying(50) DEFAULT 'pending'::character varying NOT NULL,
    ai_generated boolean DEFAULT false NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    planning_chain_id uuid,
    is_current boolean DEFAULT true NOT NULL,
    parent_version_id uuid,
    iteration_note text NOT NULL,
    version_type character varying(30) DEFAULT 'initial'::character varying NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: plans; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    client_id uuid,
    title character varying(255) NOT NULL,
    goal text NOT NULL,
    stages jsonb DEFAULT '[]'::jsonb NOT NULL,
    status character varying(50) DEFAULT 'pending'::character varying NOT NULL,
    ai_generated boolean DEFAULT false NOT NULL,
    summary text NOT NULL,
    goal_breakdown jsonb DEFAULT '{}'::jsonb NOT NULL,
    audience_platform jsonb DEFAULT '{}'::jsonb NOT NULL,
    content_system jsonb DEFAULT '{}'::jsonb NOT NULL,
    execution_review jsonb DEFAULT '{}'::jsonb NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: publish_items; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.publish_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    script_id uuid,
    topic_id uuid,
    account_id uuid NOT NULL,
    platforms character varying(50)[] DEFAULT '{}'::character varying[] NOT NULL,
    scheduled_time timestamp(6) with time zone,
    published_time timestamp(6) with time zone,
    status character varying(50) DEFAULT 'draft'::character varying NOT NULL,
    publish_data jsonb,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile,
    source_task_id uuid
);


-- Name: publish_task_logs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.publish_task_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    task_id uuid NOT NULL,
    level character varying(16) DEFAULT 'info'::character varying NOT NULL,
    message text NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


-- Name: publish_task_queue; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.publish_task_queue (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid,
    platform character varying(20) DEFAULT 'douyin'::character varying NOT NULL,
    video_path text NOT NULL,
    title character varying(255) NOT NULL,
    description text NOT NULL,
    hashtags character varying(50)[] DEFAULT '{}'::character varying[] NOT NULL,
    visibility character varying(20) DEFAULT 'public'::character varying NOT NULL,
    scheduled_time timestamp(6) with time zone,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    result jsonb DEFAULT '{}'::jsonb NOT NULL,
    failure_reason text,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile,
    parent_id uuid,
    platforms character varying(20)[] DEFAULT '{}'::character varying[] NOT NULL,
    topic_id uuid,
    script_id uuid,
    drill boolean DEFAULT false NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    started_at timestamp(6) with time zone,
    finished_at timestamp(6) with time zone
);


-- Name: review_account_bindings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.review_account_bindings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    client_id uuid,
    platform character varying(20) NOT NULL,
    profile_url text NOT NULL,
    platform_account_id character varying(128),
    nickname character varying(128),
    avatar text,
    followers integer DEFAULT 0 NOT NULL,
    last_synced_at timestamp(6) with time zone,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


-- Name: review_api_config; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.review_api_config (
    id character varying(32) DEFAULT 'default'::character varying NOT NULL,
    provider character varying(40) DEFAULT 'guaikei'::character varying NOT NULL,
    base_url text DEFAULT ''::text NOT NULL,
    token text DEFAULT ''::text NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


-- Name: review_collect_jobs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.review_collect_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    platform character varying(20) NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    message text DEFAULT ''::text NOT NULL,
    posts_added integer DEFAULT 0 NOT NULL,
    posts_updated integer DEFAULT 0 NOT NULL,
    claimed_at timestamp(3) with time zone,
    started_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    finished_at timestamp(3) with time zone,
    mode character varying(20) DEFAULT 'full'::character varying NOT NULL,
    range_start date,
    range_end date,
    logs jsonb DEFAULT '[]'::jsonb NOT NULL
);


-- Name: review_sync_jobs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.review_sync_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    platform character varying(20) NOT NULL,
    range_start date,
    range_end date,
    status character varying(20) DEFAULT 'running'::character varying NOT NULL,
    phase character varying(40) DEFAULT ''::character varying NOT NULL,
    message text DEFAULT ''::text NOT NULL,
    logs jsonb DEFAULT '[]'::jsonb NOT NULL,
    posts_fetched integer DEFAULT 0 NOT NULL,
    posts_in_range integer DEFAULT 0 NOT NULL,
    posts_added integer DEFAULT 0 NOT NULL,
    posts_skipped integer DEFAULT 0 NOT NULL,
    cost numeric(10,4),
    started_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    finished_at timestamp(3) with time zone
);


-- Name: reviews; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    publish_id uuid,
    account_id uuid NOT NULL,
    period character varying(100) NOT NULL,
    summary text NOT NULL,
    data_analysis jsonb DEFAULT '{}'::jsonb NOT NULL,
    insights text[] DEFAULT '{}'::text[] NOT NULL,
    suggestions text[] DEFAULT '{}'::text[] NOT NULL,
    ai_generated boolean DEFAULT false NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: scripts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.scripts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    topic_id uuid,
    account_id uuid NOT NULL,
    script_type character varying(50) DEFAULT 'video_on_camera'::character varying NOT NULL,
    title character varying(255) NOT NULL,
    content text NOT NULL,
    duration_seconds integer,
    shot_count integer,
    status character varying(50) DEFAULT 'pending'::character varying NOT NULL,
    ai_generated boolean DEFAULT false NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: topics; Type: TABLE; Schema: public; Owner: -

CREATE TABLE IF NOT EXISTS public.topics (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    content_plan_id uuid,
    account_id uuid NOT NULL,
    title character varying(255) NOT NULL,
    content_format character varying(50) DEFAULT 'video_on_camera'::character varying NOT NULL,
    core_hook text NOT NULL,
    suggested_publish_time timestamp(6) with time zone,
    status character varying(50) DEFAULT 'pending'::character varying NOT NULL,
    ai_generated boolean DEFAULT false NOT NULL,
    _created_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _created_by public.user_profile,
    _updated_at timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    _updated_by public.user_profile
);


-- Name: account_documents account_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.account_documents
    ADD CONSTRAINT account_documents_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: account_login_status account_login_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.account_login_status
    ADD CONSTRAINT account_login_status_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: account_posts account_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.account_posts
    ADD CONSTRAINT account_posts_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: accounts accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: client_documents client_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.client_documents
    ADD CONSTRAINT client_documents_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: clients clients_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.clients
    ADD CONSTRAINT clients_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: content_plans content_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.content_plans
    ADD CONSTRAINT content_plans_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: editing_tasks editing_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.editing_tasks
    ADD CONSTRAINT editing_tasks_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: feishu_config feishu_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.feishu_config
    ADD CONSTRAINT feishu_config_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: materials materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: plan_conversation_messages plan_conversation_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.plan_conversation_messages
    ADD CONSTRAINT plan_conversation_messages_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: planning_doc_conversation_messages planning_doc_conversation_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.planning_doc_conversation_messages
    ADD CONSTRAINT planning_doc_conversation_messages_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: planning_documents planning_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.planning_documents
    ADD CONSTRAINT planning_documents_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: planning_documents planning_documents_planning_chain_id_unique; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.planning_documents
    ADD CONSTRAINT planning_documents_planning_chain_id_unique UNIQUE (planning_chain_id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: plans plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.plans
    ADD CONSTRAINT plans_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: publish_items publish_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.publish_items
    ADD CONSTRAINT publish_items_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: publish_task_logs publish_task_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.publish_task_logs
    ADD CONSTRAINT publish_task_logs_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: publish_task_queue publish_task_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.publish_task_queue
    ADD CONSTRAINT publish_task_queue_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: review_account_bindings review_account_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.review_account_bindings
    ADD CONSTRAINT review_account_bindings_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: review_api_config review_api_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.review_api_config
    ADD CONSTRAINT review_api_config_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: review_collect_jobs review_collect_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.review_collect_jobs
    ADD CONSTRAINT review_collect_jobs_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: review_sync_jobs review_sync_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.review_sync_jobs
    ADD CONSTRAINT review_sync_jobs_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: reviews reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: scripts scripts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.scripts
    ADD CONSTRAINT scripts_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: topics topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.topics
    ADD CONSTRAINT topics_pkey PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: idx_account_documents_account_created; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_account_documents_account_created ON public.account_documents USING btree (account_id, _created_at);


-- Name: idx_account_documents_account_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_account_documents_account_id ON public.account_documents USING btree (account_id);


-- Name: idx_account_login_status_account_platform; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX IF NOT EXISTS idx_account_login_status_account_platform ON public.account_login_status USING btree (account_id, platform);


-- Name: idx_account_login_status_platform; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_account_login_status_platform ON public.account_login_status USING btree (platform);


-- Name: idx_account_login_status_status; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_account_login_status_status ON public.account_login_status USING btree (status);


-- Name: idx_account_posts_account; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_account_posts_account ON public.account_posts USING btree (account_id, platform, published_at DESC);


-- Name: idx_accounts_client_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_accounts_client_id ON public.accounts USING btree (client_id);


-- Name: idx_client_documents_client_created; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_client_documents_client_created ON public.client_documents USING btree (client_id, _created_at);


-- Name: idx_client_documents_client_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_client_documents_client_id ON public.client_documents USING btree (client_id);


-- Name: idx_plan_conversation_messages_plan_created; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_plan_conversation_messages_plan_created ON public.plan_conversation_messages USING btree (plan_id, _created_at);


-- Name: idx_plan_conversation_messages_plan_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_plan_conversation_messages_plan_id ON public.plan_conversation_messages USING btree (plan_id);


-- Name: idx_planning_doc_messages_planning_created; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_planning_doc_messages_planning_created ON public.planning_doc_conversation_messages USING btree (planning_id, _created_at);


-- Name: idx_planning_doc_messages_planning_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_planning_doc_messages_planning_id ON public.planning_doc_conversation_messages USING btree (planning_id);


-- Name: idx_planning_docs_chain_current; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX IF NOT EXISTS idx_planning_docs_chain_current ON public.planning_documents USING btree (planning_chain_id);


-- Name: idx_planning_docs_chain_version; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX IF NOT EXISTS idx_planning_docs_chain_version ON public.planning_documents USING btree (planning_chain_id, version);


-- Name: idx_planning_docs_plan_current; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_planning_docs_plan_current ON public.planning_documents USING btree (plan_id);


-- Name: idx_planning_documents_account_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_planning_documents_account_id ON public.planning_documents USING btree (account_id);


-- Name: idx_planning_documents_plan_created; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_planning_documents_plan_created ON public.planning_documents USING btree (plan_id, _created_at);


-- Name: idx_planning_documents_plan_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_planning_documents_plan_id ON public.planning_documents USING btree (plan_id);


-- Name: idx_publish_task_logs_task_created; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_publish_task_logs_task_created ON public.publish_task_logs USING btree (task_id, _created_at);


-- Name: idx_publish_task_queue_account_id; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_publish_task_queue_account_id ON public.publish_task_queue USING btree (account_id);


-- Name: idx_publish_task_queue_platform; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_publish_task_queue_platform ON public.publish_task_queue USING btree (platform);


-- Name: idx_publish_task_queue_scheduled_time; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_publish_task_queue_scheduled_time ON public.publish_task_queue USING btree (scheduled_time);


-- Name: idx_publish_task_queue_status; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_publish_task_queue_status ON public.publish_task_queue USING btree (status);


-- Name: idx_review_binding_client; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_review_binding_client ON public.review_account_bindings USING btree (client_id);


-- Name: idx_review_collect_jobs_status; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_review_collect_jobs_status ON public.review_collect_jobs USING btree (status, started_at);


-- Name: idx_review_sync_jobs_account; Type: INDEX; Schema: public; Owner: -

CREATE INDEX IF NOT EXISTS idx_review_sync_jobs_account ON public.review_sync_jobs USING btree (account_id, started_at DESC);


-- Name: uniq_account_post; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX IF NOT EXISTS uniq_account_post ON public.account_posts USING btree (account_id, platform, platform_post_id);


-- Name: uniq_review_binding_account_platform; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX IF NOT EXISTS uniq_review_binding_account_platform ON public.review_account_bindings USING btree (account_id, platform);


-- Name: account_documents account_documents_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.account_documents
    ADD CONSTRAINT account_documents_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: accounts accounts_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: client_documents client_documents_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.client_documents
    ADD CONSTRAINT client_documents_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: content_plans content_plans_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.content_plans
    ADD CONSTRAINT content_plans_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: content_plans content_plans_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.content_plans
    ADD CONSTRAINT content_plans_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.plans(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: editing_tasks editing_tasks_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.editing_tasks
    ADD CONSTRAINT editing_tasks_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: editing_tasks editing_tasks_script_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.editing_tasks
    ADD CONSTRAINT editing_tasks_script_id_fkey FOREIGN KEY (script_id) REFERENCES public.scripts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: materials materials_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: materials materials_script_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_script_id_fkey FOREIGN KEY (script_id) REFERENCES public.scripts(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: materials materials_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.topics(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: plan_conversation_messages plan_conversation_messages_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.plan_conversation_messages
    ADD CONSTRAINT plan_conversation_messages_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.plans(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: planning_doc_conversation_messages planning_doc_conversation_messages_planning_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.planning_doc_conversation_messages
    ADD CONSTRAINT planning_doc_conversation_messages_planning_id_fkey FOREIGN KEY (planning_id) REFERENCES public.planning_documents(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: planning_documents planning_documents_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.planning_documents
    ADD CONSTRAINT planning_documents_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: planning_documents planning_documents_parent_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.planning_documents
    ADD CONSTRAINT planning_documents_parent_version_id_fkey FOREIGN KEY (parent_version_id) REFERENCES public.planning_documents(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: planning_documents planning_documents_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.planning_documents
    ADD CONSTRAINT planning_documents_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.plans(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: plans plans_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.plans
    ADD CONSTRAINT plans_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: plans plans_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.plans
    ADD CONSTRAINT plans_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: publish_items publish_items_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.publish_items
    ADD CONSTRAINT publish_items_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: publish_items publish_items_script_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.publish_items
    ADD CONSTRAINT publish_items_script_id_fkey FOREIGN KEY (script_id) REFERENCES public.scripts(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: publish_items publish_items_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.publish_items
    ADD CONSTRAINT publish_items_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.topics(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: reviews reviews_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: reviews reviews_publish_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_publish_id_fkey FOREIGN KEY (publish_id) REFERENCES public.publish_items(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: scripts scripts_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.scripts
    ADD CONSTRAINT scripts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: scripts scripts_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.scripts
    ADD CONSTRAINT scripts_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.topics(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: topics topics_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.topics
    ADD CONSTRAINT topics_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;


-- Name: topics topics_content_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

DO $$ BEGIN
  ALTER TABLE ONLY public.topics
    ADD CONSTRAINT topics_content_plan_id_fkey FOREIGN KEY (content_plan_id) REFERENCES public.content_plans(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;
