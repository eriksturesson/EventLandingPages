import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import { Box, Button, SvgIcon } from '@mui/material';
import React from 'react';
import addNewSpeakerExample from '../../assets/addNewSpeakerExample.png';
import briefcaseExample from '../../assets/briefcaseExample.png';
// import companyExample from '../../assets/companyExample.png';
import ApartmentIcon from '@mui/icons-material/Apartment';
import logoExample from '../../assets/logoExample.png';
import mapImageExample from '../../assets/mapImageExample.png';
import { useDbContent } from '../../contexts/DBContentContext';
import { SectionTypes } from '../../interfaces/sectionInterfaces';
import { allowedMediaTypes, MAX_MEDIA_BYTES, uploadSiteMedia } from '../../utils/siteMedia';
import { readAndWriteToFirebase } from '../../utils/firebaseFunctions';
import { fileType } from './fileType';

export interface ParticipantCardFileUploadProps {
   order: number;
   id?: string;
   sectionID: string;
   sectionName: SectionTypes;
   pageID: string | null; // Optional, used for custom pages
}

interface ImgCardFileUploadProps {
   sectionID: string;
   order: number;
   sectionName: SectionTypes;
   className?: string;
   id: string;
   pageID: string | null; // Optional, used for custom pages
}

export function NewImgBoxFileUpload(props: ImgCardFileUploadProps): JSX.Element {
   const { sectionID, order, sectionName, id, pageID } = props;
   let backgroundImg = 'briefcase';
   let shape: 'circle' | 'square' = 'circle';
   let className = 'participant-image';
   switch (sectionName) {
      case 'fullScreenMedia':
         backgroundImg = logoExample;
         className = 'video-container';
         shape = 'square';
         break;
      case 'footer':
         backgroundImg = mapImageExample;
         className = 'kartbild';
         shape = 'square';
         break;
      case 'speakers':
         backgroundImg = addNewSpeakerExample;
         className = 'speaker-image';
         shape = 'circle';
         break;
      case 'participants':
         backgroundImg = addNewSpeakerExample;
         className = 'participant-image';
         shape = 'circle';
         break;
      case 'organizers':
         //backgroundImg = companyExample;
         className = 'organizer-logo';
         shape = 'square';
         break;
      case 'pitchCards':
         backgroundImg = briefcaseExample;
         className = 'visningsbilder';
         shape = 'square';
         break;
      default:
         backgroundImg = briefcaseExample;
         className = 'participant-image';
         shape = 'square';
   }
   let backgroundColor = shape === 'square' ? 'grey' : undefined;
   return (
      <Box
         minHeight="10rem"
         sx={{
            textAlign: 'center',
            width: '100%',
            backgroundColor: backgroundColor,
            position: 'relative',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 3,
            marginTop: '2rem',
            marginBottom: '2rem',
         }}
      >
         <Box
            sx={{
               textAlign: 'center',
               position: 'absolute',
               zIndex: 1,
            }}
         >
            <SvgIcon component={AddPhotoAlternateIcon} fontSize="large" />
            <br></br>
            <ImageButtonFileUpload sectionID={sectionID} sectionName={sectionName} order={order} id={id} pageID={pageID} />
         </Box>
         {sectionName === 'organizers' ? (
            <ApartmentIcon sx={{ fontSize: 80, color: 'white' }} />
         ) : (
            <img className={className} src={backgroundImg} />
         )}
      </Box>
   );
}

interface FileUploadProps extends ParticipantCardFileUploadProps {
   event: React.ChangeEvent<HTMLInputElement>;
   websiteID: string;
   pageID: string | null;
}

export async function fileUpload(props: FileUploadProps): Promise<void> {
   const { event, order, sectionName, sectionID, id, websiteID, pageID } = props;
   const file = event.target.files?.[0];
   if (!file) return;
   const itemID = sectionName === 'fullScreenMedia' ? fileType(file) : id;
   if (!itemID || !websiteID) {
      alert('Choose a valid site and media item first.');
      return;
   }
   if (!allowedMediaTypes.includes(file.type) || file.size === 0 || file.size > MAX_MEDIA_BYTES) {
      alert('Choose a JPEG, PNG, GIF, WebP, MP4 or WebM file up to 5 MiB.');
      return;
   }
   if (sectionName !== 'fullScreenMedia' && !file.type.startsWith('image/')) {
      alert('Choose an image for this section.');
      return;
   }
   let downloadURL: string;
   try {
      downloadURL = await uploadSiteMedia(websiteID, itemID, file);
   } catch {
      alert('Upload failed. Check your permissions and try again.');
      return;
   }
   const startRef = pageID
      ? `websites/${websiteID}/customPages/${pageID}/content/`
      : `websites/${websiteID}/homepageContent/`;
   let data: object;
   let path = startRef + `${sectionID}/content/`;
   if (sectionName === 'fullScreenMedia') {
      data = { media: downloadURL, order, id: itemID, mediaType: fileType(file) };
   } else if (sectionName === 'footer') {
      data = { mapImage: downloadURL };
   } else {
      data = { image: downloadURL, order, id: itemID };
      path += itemID + '/';
   }
   try {
      await readAndWriteToFirebase({ method: 'update', ref: path, data });
   } catch {
      alert('The file uploaded, but the page could not be updated. Please try again.');
   }
}

export function ImageButtonFileUpload(props: ParticipantCardFileUploadProps): JSX.Element {
   const { websiteID } = useDbContent();
   const { order, sectionName, sectionID, id, pageID } = props;
   return (
      <Button variant="contained" component="label">
         Upload new image or video
         <input
            hidden
            accept={allowedMediaTypes.filter(type => sectionName === 'fullScreenMedia' || type.startsWith('image/')).join(',')}
            type="file"
            id={`fileInput-${sectionID}-${id}`}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
               fileUpload({
                  event: e,
                  order,
                  sectionName,
                  sectionID,
                  id,
                  websiteID,
                  pageID,
               })
            }
         />
      </Button>
   );
}
interface EditorOfImagesProps extends ImgCardFileUploadProps {
   image: string | undefined;
}
export function EditorOfImage(props: EditorOfImagesProps) {
   const { image, sectionID, order, sectionName, className, id, pageID } = props;
   if (!image)
      return <NewImgBoxFileUpload sectionID={sectionID} order={order} sectionName={sectionName} id={id} pageID={pageID} />;
   return (
      <Box
         minHeight="10rem"
         sx={{
            textAlign: 'center',
            mt: '2rem',
            width: '100%',
            position: 'relative',
            display: 'flex',
            justifyContent: 'center',

            alignItems: sectionName === 'pitchCards' ? 'flex-start' : 'center',
            zIndex: 3,
            marginBottom: '2rem',
         }}
      >
         <Box
            sx={{
               textAlign: 'center',
               position: 'absolute',
               zIndex: 1,
            }}
         >
            <SvgIcon component={AddPhotoAlternateIcon} fontSize="large" />
            <br></br>
            <ImageButtonFileUpload sectionID={sectionID} sectionName={sectionName} order={order} id={id} pageID={pageID} />
         </Box>
         <img className={className} src={image} />
      </Box>
   );
}
