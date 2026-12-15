import { Router } from 'express';
import { uploadBulk, uploadSingle } from '../middleware/upload.js';
import { compressController } from '../controllers/compress.controller.js';
import { convertController } from '../controllers/convert.controller.js';
import { resizeController } from '../controllers/resize.controller.js';
import {
  metadataCleanController,
  metadataEditController,
  metadataReadController,
} from '../controllers/metadata.controller.js';
import { seoRenameController } from '../controllers/seo.controller.js';
import { bulkProcessController } from '../controllers/bulk.controller.js';
import { svgOptimizeController } from '../controllers/svg.controller.js';
import { faviconGenerateController } from '../controllers/favicon.controller.js';
import { healthController } from '../controllers/health.controller.js';

export const apiRouter = Router();

apiRouter.get('/health', healthController);
apiRouter.post('/compress', uploadSingle, compressController);
apiRouter.post('/convert', uploadSingle, convertController);
apiRouter.post('/resize', uploadSingle, resizeController);
apiRouter.post('/metadata/read', uploadSingle, metadataReadController);
apiRouter.post('/metadata/edit', uploadSingle, metadataEditController);
apiRouter.post('/metadata/clean', uploadSingle, metadataCleanController);
apiRouter.post('/seo/rename', seoRenameController);
apiRouter.post('/bulk/process', uploadBulk, bulkProcessController);
apiRouter.post('/svg/optimize', uploadSingle, svgOptimizeController);
apiRouter.post('/favicon/generate', uploadSingle, faviconGenerateController);
