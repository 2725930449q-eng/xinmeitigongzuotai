import { Module } from '@nestjs/common';
import { ScriptsController } from './scripts.controller';
import { ScriptsService } from './scripts.service';
import { PersonasModule } from '../personas/personas.module';
import { WritingMethodsModule } from '../writing-methods/writing-methods.module';

@Module({
  imports: [PersonasModule, WritingMethodsModule],
  controllers: [ScriptsController],
  providers: [ScriptsService],
})
export class ScriptsModule {}
