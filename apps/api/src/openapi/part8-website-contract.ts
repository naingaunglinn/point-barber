// The website schemas and operations of add-website-management as OpenAPI Part 8 writes them — copied on
// 09/Dec/2026 from point-sdd docs/api/openapi/part8-platform.yaml (components.schemas and the twelve
// `/website…` operations, P8.WEB.01 – 12), with every `$ref` written out. CI does not check out point-sdd, so the copy
// lives here, as for Parts 2 – 7 (part6-counts-contract.ts). Only the members, types, formats, enums and
// required lists are kept.

type Schema = Record<string, unknown>;

export const WEBSITE_SCHEMAS: Record<string, Schema> = {
  SiteContent: {
    type: 'object',
    properties: {
      hero_title: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      hero_subtitle: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      cover_image: {
        oneOf: [
          {
            type: 'object',
            properties: {
              attachment_id: { type: 'string', format: 'uuid' },
              url: { type: 'string' },
            },
            required: ['attachment_id', 'url'],
          },
          { type: 'null' },
        ],
      },
      share_image: {
        oneOf: [
          {
            type: 'object',
            properties: {
              attachment_id: { type: 'string', format: 'uuid' },
              url: { type: 'string' },
            },
            required: ['attachment_id', 'url'],
          },
          { type: 'null' },
        ],
      },
      seo_title: {
        oneOf: [
          {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          { type: 'null' },
        ],
      },
      seo_description: {
        oneOf: [
          {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          { type: 'null' },
        ],
      },
      announcement: {
        oneOf: [
          {
            type: 'object',
            properties: {
              text_mm: { type: 'string' },
              text_en: { type: ['string', 'null'] },
              start_date: { type: 'string', format: 'date' },
              end_date: { type: 'string', format: 'date' },
            },
            required: ['text_mm', 'start_date', 'end_date'],
          },
          { type: 'null' },
        ],
      },
      show_prices: { type: 'boolean' },
      show_barbers: { type: 'boolean' },
      about_title: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      about_text: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      about_image: {
        oneOf: [
          {
            type: 'object',
            properties: {
              attachment_id: { type: 'string', format: 'uuid' },
              url: { type: 'string' },
            },
            required: ['attachment_id', 'url'],
          },
          { type: 'null' },
        ],
      },
      gallery: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            attachment_id: { type: 'string', format: 'uuid' },
            url: { type: 'string' },
            caption_mm: { type: 'string' },
            caption_en: { type: ['string', 'null'] },
          },
          required: ['attachment_id', 'url', 'caption_mm', 'caption_en'],
        },
      },
      site_origin: { type: 'string' },
      updated_at: { type: ['string', 'null'], format: 'date-time' },
      updated_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      live_within_seconds: { type: 'integer' },
    },
    required: [
      'hero_title',
      'hero_subtitle',
      'cover_image',
      'share_image',
      'seo_title',
      'seo_description',
      'announcement',
      'show_prices',
      'show_barbers',
      'about_title',
      'about_text',
      'about_image',
      'gallery',
      'site_origin',
      'live_within_seconds',
    ],
  },
  SiteContentWrite: {
    type: 'object',
    properties: {
      hero_title: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      hero_subtitle: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      cover_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      share_image_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      seo_title: {
        oneOf: [
          {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          { type: 'null' },
        ],
      },
      seo_description: {
        oneOf: [
          {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          { type: 'null' },
        ],
      },
      announcement: {
        oneOf: [
          {
            type: 'object',
            properties: {
              text_mm: { type: 'string' },
              text_en: { type: ['string', 'null'] },
              start_date: { type: 'string', format: 'date' },
              end_date: { type: 'string', format: 'date' },
            },
            required: ['text_mm', 'start_date', 'end_date'],
          },
          { type: 'null' },
        ],
      },
      show_prices: { type: 'boolean' },
      show_barbers: { type: 'boolean' },
      about_title: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      about_text: {
        type: 'object',
        properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
        required: ['mm', 'en'],
      },
      about_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      gallery: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            attachment_id: { type: 'string', format: 'uuid' },
            caption_mm: { type: 'string' },
            caption_en: { type: ['string', 'null'] },
          },
          required: ['attachment_id', 'caption_mm', 'caption_en'],
        },
      },
      expected_updated_at: { type: ['string', 'null'], format: 'date-time' },
    },
    required: [
      'hero_title',
      'hero_subtitle',
      'cover_attachment_id',
      'share_image_attachment_id',
      'seo_title',
      'seo_description',
      'announcement',
      'show_prices',
      'show_barbers',
      'about_title',
      'about_text',
      'about_attachment_id',
      'gallery',
    ],
  },
  WebsiteOverview: {
    type: 'object',
    properties: {
      site_origin: { type: 'string' },
      content: {
        type: 'object',
        properties: {
          hero_title: {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          hero_subtitle: {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          cover_image: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  attachment_id: { type: 'string', format: 'uuid' },
                  url: { type: 'string' },
                },
                required: ['attachment_id', 'url'],
              },
              { type: 'null' },
            ],
          },
          share_image: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  attachment_id: { type: 'string', format: 'uuid' },
                  url: { type: 'string' },
                },
                required: ['attachment_id', 'url'],
              },
              { type: 'null' },
            ],
          },
          seo_title: {
            oneOf: [
              {
                type: 'object',
                properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
                required: ['mm', 'en'],
              },
              { type: 'null' },
            ],
          },
          seo_description: {
            oneOf: [
              {
                type: 'object',
                properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
                required: ['mm', 'en'],
              },
              { type: 'null' },
            ],
          },
          announcement: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  text_mm: { type: 'string' },
                  text_en: { type: ['string', 'null'] },
                  start_date: { type: 'string', format: 'date' },
                  end_date: { type: 'string', format: 'date' },
                },
                required: ['text_mm', 'start_date', 'end_date'],
              },
              { type: 'null' },
            ],
          },
          show_prices: { type: 'boolean' },
          show_barbers: { type: 'boolean' },
          about_title: {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          about_text: {
            type: 'object',
            properties: { mm: { type: 'string' }, en: { type: ['string', 'null'] } },
            required: ['mm', 'en'],
          },
          about_image: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  attachment_id: { type: 'string', format: 'uuid' },
                  url: { type: 'string' },
                },
                required: ['attachment_id', 'url'],
              },
              { type: 'null' },
            ],
          },
          gallery: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                attachment_id: { type: 'string', format: 'uuid' },
                url: { type: 'string' },
                caption_mm: { type: 'string' },
                caption_en: { type: ['string', 'null'] },
              },
              required: ['attachment_id', 'url', 'caption_mm', 'caption_en'],
            },
          },
          site_origin: { type: 'string' },
          updated_at: { type: ['string', 'null'], format: 'date-time' },
          updated_by: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  user_id: { type: 'string', format: 'uuid' },
                  display_name: { type: 'string' },
                },
                required: ['user_id', 'display_name'],
              },
              { type: 'null' },
            ],
          },
          live_within_seconds: { type: 'integer' },
        },
        required: [
          'hero_title',
          'hero_subtitle',
          'cover_image',
          'share_image',
          'seo_title',
          'seo_description',
          'announcement',
          'show_prices',
          'show_barbers',
          'about_title',
          'about_text',
          'about_image',
          'gallery',
          'site_origin',
          'live_within_seconds',
        ],
      },
      branches: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            code: { type: 'string' },
            name_mm: { type: 'string' },
            name_en: { type: ['string', 'null'] },
            is_public: { type: 'boolean' },
            map_url: { type: ['string', 'null'] },
            hours_configured: { type: 'boolean' },
            next_closure: {
              oneOf: [
                {
                  type: 'object',
                  properties: {
                    start_date: { type: 'string', format: 'date' },
                    end_date: { type: 'string', format: 'date' },
                    notice_mm: { type: 'string' },
                    notice_en: { type: ['string', 'null'] },
                  },
                  required: ['start_date', 'end_date', 'notice_mm', 'notice_en'],
                },
                { type: 'null' },
              ],
            },
            editable: { type: 'boolean' },
          },
          required: [
            'id',
            'code',
            'name_mm',
            'is_public',
            'hours_configured',
            'next_closure',
            'editable',
          ],
        },
      },
      counts: {
        type: 'object',
        properties: {
          public_branches: { type: 'integer' },
          services_on_website: { type: 'integer' },
          public_team: { type: 'integer' },
        },
        required: ['public_branches', 'services_on_website', 'public_team'],
      },
      actions: {
        type: 'object',
        properties: { can_edit_content: { type: 'boolean' }, can_revalidate: { type: 'boolean' } },
        required: ['can_edit_content', 'can_revalidate'],
      },
    },
    required: ['site_origin', 'content', 'branches', 'counts', 'actions'],
  },
  BranchHoursWeek: {
    type: 'object',
    properties: {
      branch_id: { type: 'string', format: 'uuid' },
      configured: { type: 'boolean' },
      days: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            day_of_week: { type: 'integer' },
            is_closed: { type: 'boolean' },
            opens_at: { type: ['string', 'null'] },
            closes_at: { type: ['string', 'null'] },
          },
          required: ['day_of_week', 'is_closed', 'opens_at', 'closes_at'],
        },
      },
      updated_at: { type: ['string', 'null'], format: 'date-time' },
      updated_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
    },
    required: ['branch_id', 'configured', 'days'],
  },
  BranchHoursWrite: {
    type: 'object',
    properties: {
      days: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            day_of_week: { type: 'integer' },
            is_closed: { type: 'boolean' },
            opens_at: { type: ['string', 'null'] },
            closes_at: { type: ['string', 'null'] },
          },
          required: ['day_of_week', 'is_closed', 'opens_at', 'closes_at'],
        },
      },
      expected_updated_at: { type: ['string', 'null'], format: 'date-time' },
    },
    required: ['days'],
  },
  BranchClosure: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      branch_id: { type: 'string', format: 'uuid' },
      start_date: { type: 'string', format: 'date' },
      end_date: { type: 'string', format: 'date' },
      notice_mm: { type: 'string' },
      notice_en: { type: ['string', 'null'] },
      state: { type: 'string', enum: ['upcoming', 'current', 'ended', 'archived'] },
      created_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
    },
    required: [
      'id',
      'branch_id',
      'start_date',
      'end_date',
      'notice_mm',
      'state',
      'created_by',
      'created_at',
      'updated_at',
    ],
  },
  ClosureCreate: {
    type: 'object',
    properties: {
      branch_id: { type: 'string', format: 'uuid' },
      start_date: { type: 'string', format: 'date' },
      end_date: { type: 'string', format: 'date' },
      notice_mm: { type: 'string' },
      notice_en: { type: ['string', 'null'] },
    },
    required: ['branch_id', 'start_date', 'end_date', 'notice_mm'],
  },
  ClosureUpdate: {
    type: 'object',
    properties: {
      start_date: { type: 'string', format: 'date' },
      end_date: { type: 'string', format: 'date' },
      notice_mm: { type: 'string' },
      notice_en: { type: ['string', 'null'] },
      expected_updated_at: { type: 'string', format: 'date-time' },
    },
    required: ['expected_updated_at'],
  },
  ArchiveRequest: { type: 'object', properties: { reason: { type: ['string', 'null'] } } },
  AffectedBooking: {
    type: 'object',
    properties: {
      booking_id: { type: 'string', format: 'uuid' },
      starts_at: { type: 'string', format: 'date-time' },
      booked_employee: {
        type: 'object',
        properties: { id: { type: 'string', format: 'uuid' }, display_name: { type: 'string' } },
        required: ['id', 'display_name'],
      },
      customer_name: { type: ['string', 'null'] },
      customer_phone: { type: ['string', 'null'] },
    },
    required: ['booking_id', 'starts_at', 'booked_employee'],
  },
  ClosureResult: {
    type: 'object',
    properties: {
      closure: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          branch_id: { type: 'string', format: 'uuid' },
          start_date: { type: 'string', format: 'date' },
          end_date: { type: 'string', format: 'date' },
          notice_mm: { type: 'string' },
          notice_en: { type: ['string', 'null'] },
          state: { type: 'string', enum: ['upcoming', 'current', 'ended', 'archived'] },
          created_by: {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
          archived_at: { type: ['string', 'null'], format: 'date-time' },
        },
        required: [
          'id',
          'branch_id',
          'start_date',
          'end_date',
          'notice_mm',
          'state',
          'created_by',
          'created_at',
          'updated_at',
        ],
      },
      affected_bookings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            booking_id: { type: 'string', format: 'uuid' },
            starts_at: { type: 'string', format: 'date-time' },
            booked_employee: {
              type: 'object',
              properties: {
                id: { type: 'string', format: 'uuid' },
                display_name: { type: 'string' },
              },
              required: ['id', 'display_name'],
            },
            customer_name: { type: ['string', 'null'] },
            customer_phone: { type: ['string', 'null'] },
          },
          required: ['booking_id', 'starts_at', 'booked_employee'],
        },
      },
      warnings: {
        type: 'array',
        items: {
          type: 'object',
          properties: { code: { type: 'string' }, params: { type: 'object' } },
          required: ['code'],
        },
      },
    },
    required: ['closure', 'affected_bookings', 'warnings'],
  },
  TeamProfile: {
    type: 'object',
    properties: {
      employee_id: { type: 'string', format: 'uuid' },
      employee_code: { type: 'string' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      photo_url: { type: ['string', 'null'] },
      public_profile: { type: 'boolean' },
      public_specialty_mm: { type: ['string', 'null'] },
      public_specialty_en: { type: ['string', 'null'] },
      public_rating: { type: ['number', 'null'] },
      branches: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            name_mm: { type: 'string' },
            name_en: { type: ['string', 'null'] },
          },
          required: ['code', 'name_mm'],
        },
      },
      today_branches: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            name_mm: { type: 'string' },
            name_en: { type: ['string', 'null'] },
            starts_at: { type: 'string', format: 'date-time' },
            ends_at: { type: 'string', format: 'date-time' },
          },
          required: ['code', 'name_mm', 'starts_at', 'ends_at'],
        },
      },
      shown_on_site: { type: 'boolean' },
      actions: {
        type: 'object',
        properties: { can_edit_profile: { type: 'boolean' }, can_rate: { type: 'boolean' } },
        required: ['can_edit_profile', 'can_rate'],
      },
    },
    required: [
      'employee_id',
      'employee_code',
      'name_mm',
      'public_profile',
      'branches',
      'today_branches',
      'shown_on_site',
      'actions',
    ],
  },
  SharePreview: {
    type: 'object',
    properties: {
      url: { type: 'string' },
      locale: { type: 'string', enum: ['my', 'en'] },
      title: { type: 'string' },
      description: { type: ['string', 'null'] },
      image: {
        oneOf: [
          {
            type: 'object',
            properties: {
              url: { type: 'string' },
              width: { type: 'integer' },
              height: { type: 'integer' },
            },
            required: ['url', 'width', 'height'],
          },
          { type: 'null' },
        ],
      },
      site_name: { type: 'string' },
      warnings: {
        type: 'array',
        items: {
          type: 'object',
          properties: { code: { type: 'string' }, params: { type: 'object' } },
          required: ['code'],
        },
      },
    },
    required: ['url', 'locale', 'title', 'image', 'site_name', 'warnings'],
  },
  BookingQr: {
    type: 'object',
    properties: {
      branch_id: { type: 'string', format: 'uuid' },
      code: { type: 'string' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      url: { type: 'string' },
      display_url: { type: 'string' },
      logo_url: { type: ['string', 'null'] },
      is_public: { type: 'boolean' },
    },
    required: ['branch_id', 'code', 'name_mm', 'url', 'display_url', 'is_public'],
  },
  RevalidateRequest: {
    type: 'object',
    properties: { tags: { type: 'array', items: { type: 'string' } } },
  },
};

/** `<method> <path>` → operation id, parameter names in order, request body and success answer (P8.WEB.01 – 12). */
export const WEBSITE_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'get /website': {
    operationId: 'websiteOverview',
    parameters: [],
    status: '200',
    answer: 'WebsiteOverview',
  },
  'put /website/content': {
    operationId: 'websiteContentPut',
    parameters: ['X-Requested-With'],
    status: '200',
    body: 'SiteContentWrite',
    answer: 'SiteContent',
  },
  'get /website/branches/{branch_id}/hours': {
    operationId: 'websiteHoursGet',
    parameters: ['branch_id'],
    status: '200',
    answer: 'BranchHoursWeek',
  },
  'put /website/branches/{branch_id}/hours': {
    operationId: 'websiteHoursPut',
    parameters: ['branch_id', 'X-Requested-With'],
    status: '200',
    body: 'BranchHoursWrite',
    answer: 'BranchHoursWeek',
  },
  'get /website/closures': {
    operationId: 'websiteClosureList',
    parameters: ['branch_id', 'from', 'to', 'include_archived', 'cursor', 'limit'],
    status: '200',
  },
  'post /website/closures': {
    operationId: 'websiteClosureCreate',
    parameters: ['X-Requested-With'],
    status: '201',
    body: 'ClosureCreate',
    answer: 'ClosureResult',
  },
  'patch /website/closures/{id}': {
    operationId: 'websiteClosureUpdate',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    body: 'ClosureUpdate',
    answer: 'ClosureResult',
  },
  'post /website/closures/{id}/archive': {
    operationId: 'websiteClosureArchive',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    body: 'ArchiveRequest',
    answer: 'BranchClosure',
  },
  'get /website/team': { operationId: 'websiteTeam', parameters: [], status: '200' },
  'get /website/share-preview': {
    operationId: 'websiteSharePreview',
    parameters: ['locale', 'path'],
    status: '200',
    answer: 'SharePreview',
  },
  'get /website/booking-qr/{branch_id}': {
    operationId: 'websiteBookingQr',
    parameters: ['branch_id'],
    status: '200',
    answer: 'BookingQr',
  },
  'post /website/revalidate': {
    operationId: 'websiteRevalidate',
    parameters: ['X-Requested-With'],
    status: '202',
    body: 'RevalidateRequest',
  },
};
