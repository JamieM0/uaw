/* Starting points for an empty Digital view. */
import { unitsOf } from './digital-kinds.js';
import * as canvas from '../canvas.js';
import { remPixels } from '../parts.js';
import { html } from '../html.js';
import { fixed, drawing } from './digital-drawing.js';

/* ---------- Starting points ---------- */
export const STARTS = [
  [
    'drive',
    'Shared drive',
    'Files that people open and update.',
    {
      digital_locations: [
        {
          id: 'shared_drive',
          name: 'Shared drive',
          type: 'file_system',
          storage_type: 'file_system',
          x: 4,
          y: 4,
          width: 18,
          height: 15.5
        }
      ],
      digital_objects: [
        ['rota', 'Rota', 'file'],
        ['order_sheet', 'Order sheet', 'file'],
        ['checklists', 'Checklists', 'folder']
      ].map(([id, name, type]) => ({
        id,
        name,
        type,
        properties: { location_id: 'shared_drive', permissions: 'read_write' }
      })),
      connections: []
    }
  ],
  [
    'database',
    'Database with a backup',
    'Records that are copied somewhere safe.',
    {
      digital_locations: [
        {
          id: 'main_database',
          name: 'Database',
          type: 'database',
          storage_type: 'database',
          x: 4,
          y: 4,
          width: 13.5,
          height: 9
        },
        {
          id: 'backup_store',
          name: 'Backup',
          type: 'backup',
          storage_type: 'backup',
          x: 22.5,
          y: 4,
          width: 13.5,
          height: 9
        }
      ],
      digital_objects: [
        {
          id: 'records',
          name: 'Records',
          type: 'database',
          properties: { location_id: 'main_database', permissions: 'read_write' }
        }
      ],
      connections: [
        { id: 'records_to_backup_store', from: 'records', to: 'backup_store', type: 'backup', properties: {} }
      ]
    }
  ],
  [
    'service',
    'Service and database',
    'An application that reads and writes data.',
    {
      digital_locations: [
        {
          id: 'app_server',
          name: 'Server',
          type: 'server',
          storage_type: 'server',
          x: 4,
          y: 4,
          width: 13.5,
          height: 9
        },
        {
          id: 'app_database',
          name: 'Database',
          type: 'database',
          storage_type: 'database',
          x: 22.5,
          y: 4,
          width: 13.5,
          height: 9
        }
      ],
      digital_objects: [
        {
          id: 'website',
          name: 'Website',
          type: 'service',
          properties: { location_id: 'app_server', permissions: 'execute' }
        },
        {
          id: 'bookings',
          name: 'Bookings',
          type: 'database',
          properties: { location_id: 'app_database', permissions: 'read_write' }
        }
      ],
      connections: [
        { id: 'website_to_bookings', from: 'website', to: 'bookings', type: 'data_flow', properties: {} }
      ]
    }
  ],
  [
    'folders',
    'In, work and out',
    'Files that move from folder to folder as work is done.',
    {
      digital_locations: [
        ['incoming', 'Incoming', 4],
        ['in_work', 'In work', 16.5],
        ['finished', 'Finished', 29]
      ].map(([id, name, x]) => ({
        id,
        name,
        type: 'file_system',
        storage_type: 'file_system',
        x,
        y: 4,
        width: 10.5,
        height: 9
      })),
      digital_objects: [
        {
          id: 'request',
          name: 'Request',
          type: 'document',
          properties: { location_id: 'incoming', permissions: 'read_write' }
        }
      ],
      connections: [
        { id: 'incoming_to_in_work', from: 'incoming', to: 'in_work', type: 'data_flow', properties: {} },
        { id: 'in_work_to_finished', from: 'in_work', to: 'finished', type: 'data_flow', properties: {} }
      ]
    }
  ],
  [
    'cloud',
    'Office and cloud',
    'A server on site that keeps a copy in the cloud.',
    {
      digital_locations: [
        {
          id: 'office_server',
          name: 'Office server',
          type: 'server',
          storage_type: 'server',
          x: 4,
          y: 4,
          width: 13.5,
          height: 9
        },
        {
          id: 'cloud_storage',
          name: 'Cloud',
          type: 'cloud',
          storage_type: 'cloud',
          x: 22.5,
          y: 4,
          width: 13.5,
          height: 9
        }
      ],
      digital_objects: [
        {
          id: 'project_files',
          name: 'Project files',
          type: 'folder',
          properties: { location_id: 'office_server', permissions: 'read_write' }
        },
        {
          id: 'cloud_copy',
          name: 'Cloud copy',
          type: 'folder',
          properties: { location_id: 'cloud_storage', permissions: 'read_only' }
        }
      ],
      connections: [
        {
          id: 'project_files_to_cloud',
          from: 'project_files',
          to: 'cloud_copy',
          type: 'sync',
          properties: {}
        }
      ]
    }
  ],
  [
    'readings',
    'Machine readings',
    'A machine writes a log, and a report is made from it.',
    {
      digital_locations: [
        {
          id: 'machine_controller',
          name: 'Controller',
          type: 'network',
          storage_type: 'network',
          x: 4,
          y: 4,
          width: 13.5,
          height: 9
        },
        {
          id: 'records_database',
          name: 'Records',
          type: 'database',
          storage_type: 'database',
          x: 22.5,
          y: 4,
          width: 13.5,
          height: 12
        }
      ],
      digital_objects: [
        ['machine_log', 'Machine log', 'log', 'machine_controller'],
        ['readings', 'Readings', 'database', 'records_database'],
        ['daily_report', 'Daily report', 'document', 'records_database']
      ].map(([id, name, type, location]) => ({
        id,
        name,
        type,
        properties: { location_id: location, permissions: 'read_write' }
      })),
      connections: [
        {
          id: 'machine_log_to_readings',
          from: 'machine_log',
          to: 'readings',
          type: 'data_flow',
          properties: {}
        }
      ]
    }
  ]
];
export function still(space) {
  const boxes = new Map(space.digital_locations.map((l) => [l.id, unitsOf(l)]));
  const bounds = canvas.boundsOf(boxes.values());
  const px = remPixels();
  const scale = 0.53 * px;
  return html`<span
    class="world"
    style="left:calc(50% - ${fixed((bounds.x + bounds.width / 2) * scale)}px);top:calc(50% - ${fixed((bounds.y + bounds.height / 2) * scale)}px)"
    >${drawing(space, { scale, x: 0, y: 0 }, boxes)}</span
  >`;
}
