import { IsString, Matches, MaxLength } from 'class-validator';

export class UpdateConversationDto {
  @IsString()
  @MaxLength(200)
  @Matches(/\S/, { message: 'title must not be blank' })
  title: string;
}
